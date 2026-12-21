// MOSP design system: Range sliders.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Dragging a slider (input.form-range) with a mouse or pen
// ---------------------------------------------------------------------------
//
// A browser drags a slider's thumb by holding on to the pointer. In some
// browsers that hold slips, and the thumb then follows the pointer only while
// the pointer is over it: move quickly, or off the thumb, and it stops. Here
// the design system follows the pointer across the whole document from the
// moment the slider is pressed until the button is let go, and sets the value
// from where the pointer is along the slider, firing input as it changes and
// change once at the end, as the browser does. Pressing the thumb takes hold
// of it where it was pressed, so it does not jump; pressing the track moves
// the thumb there. Touch, the keyboard and disabled sliders are the browser's.

// The thumb's width, from --mosp-range-thumb (styles.css), in pixels.
function mospRangeThumbPx(input) {
  const view = input.ownerDocument.defaultView;
  const raw = view.getComputedStyle(input).getPropertyValue('--mosp-range-thumb').trim();
  const size = parseFloat(raw);
  if (!Number.isFinite(size) || size <= 0) return 20;
  if (raw.endsWith('rem')) {
    const root = parseFloat(view.getComputedStyle(input.ownerDocument.documentElement).fontSize);
    return size * (Number.isFinite(root) && root > 0 ? root : 16);
  }
  if (raw.endsWith('em')) {
    const own = parseFloat(view.getComputedStyle(input).fontSize);
    return size * (Number.isFinite(own) && own > 0 ? own : 16);
  }
  return size;
}

function mospRangeBounds(input) {
  const number = (value, fallback) => {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const min = number(input.min, 0);
  const max = Math.max(min, number(input.max, 100));
  const step = input.getAttribute('step') === 'any' ? null : number(input.getAttribute('step'), 1) || 1;
  const rtl = input.ownerDocument.defaultView.getComputedStyle(input).direction === 'rtl';
  return { min, max, step, rtl };
}

// The thumb's centre runs from half a thumb in from one end of the slider to
// half a thumb in from the other.
function mospRangeGeometry(input) {
  const rect = input.getBoundingClientRect();
  const thumb = Math.min(mospRangeThumbPx(input), rect.width);
  return { left: rect.left + thumb / 2, span: Math.max(0, rect.width - thumb), thumb };
}

/**
 * The value a slider takes for a pointer at `clientX`, `grab` pixels from the
 * thumb's centre: clamped to min and max and rounded to the step, as a string.
 */
export function rangeValueAt(input, clientX, grab = 0) {
  const { min, max, step, rtl } = mospRangeBounds(input);
  if (max <= min) return String(min);
  const { left, span } = mospRangeGeometry(input);
  let ratio = span > 0 ? (clientX - grab - left) / span : 0;
  ratio = Math.min(1, Math.max(0, ratio));
  if (rtl) ratio = 1 - ratio;
  let value = min + ratio * (max - min);
  if (step) {
    const steps = Math.round((value - min) / step);
    const top = Math.floor((max - min) / step + 1e-9);
    value = min + Math.min(steps, top) * step;
    const decimals = (String(step).split('.')[1] || '').length;
    value = Number(value.toFixed(Math.min(20, decimals + (String(min).split('.')[1] || '').length)));
  }
  return String(value);
}

// Where the thumb's centre is now, in client pixels.
function mospRangeThumbCentre(input) {
  const { min, max, rtl } = mospRangeBounds(input);
  const { left, span } = mospRangeGeometry(input);
  let ratio = max > min ? (parseFloat(input.value) - min) / (max - min) : 0;
  ratio = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  if (rtl) ratio = 1 - ratio;
  return left + ratio * span;
}

function mospRangeSet(input, value) {
  if (input.value === value) return;
  input.value = value;
  const view = input.ownerDocument.defaultView;
  input.dispatchEvent(new view.Event('input', { bubbles: true }));
}

const mospRangeDocs = new WeakSet();

/**
 * Drag every .form-range slider in a document with the design system's
 * pointer handling (see above). Installed on the page's document when the
 * design system loads; calling it again does nothing.
 */
export function installRangeDrag(doc = document) {
  if (!doc || mospRangeDocs.has(doc)) return;
  mospRangeDocs.add(doc);
  let drag = null;

  const end = () => {
    if (!drag) return;
    const { input, start } = drag;
    drag = null;
    if (input.value !== start) {
      input.dispatchEvent(new input.ownerDocument.defaultView.Event('change', { bubbles: true }));
    }
  };

  doc.addEventListener(
    'pointerdown',
    (ev) => {
      const input = ev.target?.closest?.('input.form-range[type="range"]');
      if (!input || input.disabled || ev.button !== 0 || ev.pointerType === 'touch') return;
      if (ev.isPrimary === false) return;
      // The browser's own drag would compete with this one.
      ev.preventDefault();
      end();
      input.focus({ preventScroll: true });
      const centre = mospRangeThumbCentre(input);
      const half = mospRangeGeometry(input).thumb / 2;
      const grab = Math.abs(ev.clientX - centre) <= half ? ev.clientX - centre : 0;
      drag = { input, pointerId: ev.pointerId, grab, start: input.value };
      try {
        input.setPointerCapture?.(ev.pointerId);
      } catch {
        // Following the pointer over the document does without it.
      }
      mospRangeSet(input, rangeValueAt(input, ev.clientX, grab));
    },
    true,
  );
  doc.addEventListener(
    'pointermove',
    (ev) => {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      // The button was let go where the page could not see it.
      if (!(ev.buttons & 1)) {
        end();
        return;
      }
      mospRangeSet(drag.input, rangeValueAt(drag.input, ev.clientX, drag.grab));
    },
    true,
  );
  for (const type of ['pointerup', 'pointercancel']) {
    doc.addEventListener(
      type,
      (ev) => {
        if (drag && ev.pointerId === drag.pointerId) end();
      },
      true,
    );
  }
  doc.defaultView?.addEventListener('blur', end);
}

if (typeof document !== 'undefined') installRangeDrag(document);
