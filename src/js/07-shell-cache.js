// MOSP design system: The page shell a tab keeps between pages.
// This file is concatenated by scripts/build.mjs into the bundle, and into
// dist/theme-boot.js, which reads it before the first paint.

// ---------------------------------------------------------------------------
// Kept page shell
// ---------------------------------------------------------------------------
//
// An application's server writes the version of the account's navigation into
// each page it serves, as <meta name="mosp-shell" content="...">: a digest of
// everything the navigation is drawn from. The tab keeps the last shell it
// drew (sessionStorage) with that version. A page whose version matches draws
// the kept navigation at once and hides what it hid; any other page, the first
// after signing in or after an administrator changed what the account sees,
// waits for its own shell, so nothing appears and then vanishes. Counts are
// never kept: a page asks for its own.

const MOSP_SHELL_STORAGE_KEY = 'mosp:shell';
// What a kept shell may hide before the first paint: feature keys (elements
// marked data-feature="key") and the paths of pages links lead to.
const MOSP_SHELL_FEATURE = /^[a-z0-9_-]{1,64}$/;
const MOSP_SHELL_PATH = /^\/[A-Za-z0-9._~/-]{0,256}$/;

// The tab's sessionStorage, or null where the browser refuses it.
function mospShellStore() {
  try {
    return globalThis.sessionStorage || null;
  } catch {
    return null;
  }
}

/**
 * The navigation version the server wrote into this page, or ''.
 */
function mospShellVersion(doc = document) {
  const meta = doc.querySelector('meta[name="mosp-shell"]');
  return String(meta?.getAttribute('content') || '').trim();
}

/**
 * The shell this tab kept, when it is the version this page names; else null.
 */
function mospKeptShell(version, storage = mospShellStore()) {
  if (!version || !storage) return null;
  try {
    const kept = JSON.parse(storage.getItem(MOSP_SHELL_STORAGE_KEY) || 'null');
    return kept && typeof kept === 'object' && kept.version === version ? kept : null;
  } catch {
    return null;
  }
}

/**
 * Keep a shell for the tab's next page. `shell.version` names it.
 */
function mospKeepShell(shell, storage = mospShellStore()) {
  if (!storage || !shell?.version) return;
  try {
    storage.setItem(MOSP_SHELL_STORAGE_KEY, JSON.stringify(shell));
  } catch {
    // A full or refused store only means the next page waits for its shell.
  }
}

/**
 * Forget the kept shell, as on signing out or changing what accounts see.
 */
function mospForgetShell(storage = mospShellStore()) {
  try {
    storage?.removeItem(MOSP_SHELL_STORAGE_KEY);
  } catch {}
}

/**
 * CSS hiding what a kept shell hid: elements of switched-off features and
 * links to their pages. Anything not of the expected form is left out.
 */
function mospShellHideRules(hide) {
  const features = (Array.isArray(hide?.features) ? hide.features : []).filter(
    (key) => typeof key === 'string' && MOSP_SHELL_FEATURE.test(key),
  );
  const paths = (Array.isArray(hide?.paths) ? hide.paths : []).filter(
    (path) => typeof path === 'string' && MOSP_SHELL_PATH.test(path),
  );
  const selectors = [
    ...features.map((key) => `[data-feature="${key}"]`),
    ...paths.flatMap((path) => [`a[href="${path}"]`, `a[href^="${path}?"]`, `a[href^="${path}#"]`]),
  ];
  return selectors.length ? `${selectors.join(',')}{display:none!important}` : '';
}

/**
 * Before the first paint: mark the page "kept" when this tab's shell is the
 * version the page names, hiding what that shell hid, and "pending" when it
 * names another. A pending page skips the browser's page transition: its
 * navigation is not ready to be shown. A page that names no version, as for
 * the signed out, is "none" and forgets the kept shell.
 */
function mospBootShell(doc = document, win = globalThis) {
  let storage = null;
  try { storage = win.sessionStorage || null; } catch {}
  const version = mospShellVersion(doc);
  // A page without a version is one for the signed out: nothing kept from an
  // account outlives its session in the tab.
  if (!version) mospForgetShell(storage);
  const kept = mospKeptShell(version, storage);
  doc.documentElement.dataset.mospShell = kept ? 'kept' : (version ? 'pending' : 'none');
  if (kept) {
    const css = mospShellHideRules(kept.hide);
    if (css) {
      const style = doc.createElement('style');
      style.id = 'mospShellHide';
      style.textContent = css;
      doc.head.appendChild(style);
    }
  } else if (version) {
    win.addEventListener?.('pagereveal', (event) => {
      const transition = event.viewTransition;
      if (!transition) return;
      // Skipping rejects the transition's ready promise; nothing waits on it.
      transition.ready?.catch?.(() => {});
      transition.skipTransition();
    });
  }
  return kept;
}

/**
 * The page has drawn its navigation from its own shell: what the boot hid
 * gives way to the application's own hiding.
 */
function mospShellApplied(doc = document) {
  doc.getElementById('mospShellHide')?.remove();
  doc.documentElement.dataset.mospShell = 'applied';
}

/**
 * What `cfg.boot` gives the navbar in place of a request: `me`, `frameworks`,
 * `savedSearches` and `bell` (counts by summary endpoint), each a value or a
 * promise of one. Undefined when the part is not given or its promise fails,
 * so the navbar asks for it as usual.
 */
async function _boot(cfg, part) {
  const boot = cfg?.boot;
  if (!boot || !Object.prototype.hasOwnProperty.call(boot, part)) return undefined;
  try {
    return (await boot[part]) ?? undefined;
  } catch {
    return undefined;
  }
}
