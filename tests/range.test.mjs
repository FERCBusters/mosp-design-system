// Dragging a slider: the value for a point along it, taking hold of the thumb
// without moving it, following the pointer anywhere until the button is let
// go, the events a drag fires, and what is left to the browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../src/js/240-range.js', import.meta.url), 'utf8');

// A slider 220 pixels wide from x=10 with a 20 pixel thumb: the thumb's
// centre runs from x=20 (the minimum) to x=220 (the maximum).
function mount(t, attrs = 'min="0" max="100" value="40"', style = '--mosp-range-thumb: 20px') {
  const dom = new JSDOM(
    `<!doctype html><body><input id="r" class="form-range" type="range" ${attrs} style="${style}">
      <input id="plain" type="range" min="0" max="100" value="40"><div id="elsewhere"></div></body>`,
    { runScripts: 'outside-only' },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const api = vm.runInContext(
    `${source.replace(/^export /gm, '')}\n({ rangeValueAt, installRangeDrag })`,
    dom.getInternalVMContext(),
  );
  const input = window.document.getElementById('r');
  for (const el of [input, window.document.getElementById('plain')]) {
    el.getBoundingClientRect = () => ({ left: 10, right: 230, width: 220, top: 100, bottom: 124, height: 24 });
  }
  const events = [];
  input.addEventListener('input', () => events.push(`input ${input.value}`));
  input.addEventListener('change', () => events.push(`change ${input.value}`));
  // jsdom has no PointerEvent: a mouse event of the pointer type, with the
  // pointer's fields.
  const pointer = (target, type, clientX, extra = {}) => {
    const { pointerId = 1, pointerType = 'mouse', isPrimary = true, ...rest } = extra;
    const ev = new window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      ...rest,
    });
    Object.defineProperties(ev, {
      pointerId: { value: pointerId },
      pointerType: { value: pointerType },
      isPrimary: { value: isPrimary },
    });
    target.dispatchEvent(ev);
    return ev;
  };
  return { window, api, input, events, pointer, doc: window.document };
}

test('the value for a point along the slider', (t) => {
  const { api, input } = mount(t);
  const at = (x, grab) => api.rangeValueAt(input, x, grab);
  assert.equal(at(20), '0');
  assert.equal(at(220), '100');
  assert.equal(at(120), '50');
  assert.equal(at(-500), '0');
  assert.equal(at(5000), '100');
  assert.equal(at(121), '51');
  // Taken hold of 6 pixels right of the thumb's centre.
  assert.equal(at(126, 6), '50');
  input.setAttribute('step', '25');
  assert.equal(at(160), '75');
  assert.equal(at(140), '50');
  input.setAttribute('step', 'any');
  assert.equal(at(121), '50.5');
});

test('steps, decimals and bounds as the browser keeps them', (t) => {
  const { api, input } = mount(t, 'min="1" max="5" step="1" value="3"');
  assert.equal(api.rangeValueAt(input, 20), '1');
  assert.equal(api.rangeValueAt(input, 220), '5');
  assert.equal(api.rangeValueAt(input, 125), '3');
  input.setAttribute('min', '0');
  input.setAttribute('max', '1');
  input.setAttribute('step', '0.1');
  assert.equal(api.rangeValueAt(input, 20 + 200 * 0.3), '0.3');
  // A maximum off the step: the last step below it.
  input.setAttribute('max', '10');
  input.setAttribute('step', '3');
  assert.equal(api.rangeValueAt(input, 220), '9');
  // A slider with no room: its minimum.
  input.setAttribute('max', '0');
  assert.equal(api.rangeValueAt(input, 220), '0');
});

test('right to left, the minimum is on the right', (t) => {
  const { api, input } = mount(t, 'min="0" max="100" value="40"', '--mosp-range-thumb: 20px; direction: rtl');
  assert.equal(api.rangeValueAt(input, 20), '100');
  assert.equal(api.rangeValueAt(input, 220), '0');
});

test('the thumb size comes from the style, in rem, em or pixels', (t) => {
  const { api, input, window } = mount(t, 'min="0" max="100" value="40"', '--mosp-range-thumb: 1.25rem');
  // 1.25rem of 16px: the centre starts at 10 + 10.
  assert.equal(api.rangeValueAt(input, 20), '0');
  input.style.setProperty('--mosp-range-thumb', '2em');
  // 2em of 16px: the centre starts at 10 + 16.
  assert.equal(api.rangeValueAt(input, 26), '0');
  assert.equal(api.rangeValueAt(input, 25 + 188), '99');
  input.style.setProperty('--mosp-range-thumb', 'none');
  assert.equal(api.rangeValueAt(input, 20), '0');
  assert.equal(window.getComputedStyle(input).getPropertyValue('--mosp-range-thumb').trim(), 'none');
});

test('a drag follows the pointer anywhere until the button is let go', (t) => {
  const { input, events, pointer, doc } = mount(t);
  // Pressed on the thumb (value 40 has its centre at x=100), a little off
  // centre: it does not jump.
  const down = pointer(input, 'pointerdown', 104);
  assert.equal(down.defaultPrevented, true);
  assert.equal(doc.activeElement, input);
  assert.equal(input.value, '40');
  // The pointer leaves the slider: moves anywhere in the page still count.
  pointer(doc.getElementById('elsewhere'), 'pointermove', 164);
  pointer(doc.body, 'pointermove', 9999);
  pointer(doc.body, 'pointermove', 9999);
  assert.equal(input.value, '100');
  pointer(doc.body, 'pointerup', 9999);
  assert.deepEqual(events, ['input 70', 'input 100', 'change 100']);
  // After it, moving the pointer changes nothing.
  pointer(doc.body, 'pointermove', 20);
  assert.equal(input.value, '100');
});

test('pressing the track moves the thumb there; a press that changes nothing fires no change', (t) => {
  const { input, events, pointer, doc } = mount(t);
  pointer(input, 'pointerdown', 170);
  assert.equal(input.value, '75');
  pointer(doc.body, 'pointercancel', 170);
  assert.deepEqual(events, ['input 75', 'change 75']);
  events.length = 0;
  pointer(input, 'pointerdown', 170);
  pointer(doc.body, 'pointerup', 170);
  assert.deepEqual(events, []);
});

test('a button let go outside the window ends the drag at the next move', (t) => {
  const { input, events, pointer, doc } = mount(t);
  pointer(input, 'pointerdown', 100);
  pointer(doc.body, 'pointermove', 140);
  pointer(doc.body, 'pointermove', 220, { buttons: 0 });
  pointer(doc.body, 'pointermove', 220);
  assert.deepEqual(events, ['input 60', 'change 60']);
});

test('the window losing focus ends the drag', (t) => {
  const { input, events, pointer, doc, window } = mount(t);
  pointer(input, 'pointerdown', 100);
  pointer(doc.body, 'pointermove', 120);
  window.dispatchEvent(new window.Event('blur'));
  pointer(doc.body, 'pointermove', 220);
  assert.deepEqual(events, ['input 50', 'change 50']);
});

test('another pointer, touch, other buttons, plain and disabled sliders are left to the browser', (t) => {
  const { input, events, pointer, doc } = mount(t);
  for (const extra of [{ pointerType: 'touch' }, { button: 2 }, { isPrimary: false }]) {
    const ev = pointer(input, 'pointerdown', 200, extra);
    assert.equal(ev.defaultPrevented, false);
  }
  const plain = pointer(doc.getElementById('plain'), 'pointerdown', 200);
  assert.equal(plain.defaultPrevented, false);
  input.disabled = true;
  assert.equal(pointer(input, 'pointerdown', 200).defaultPrevented, false);
  input.disabled = false;
  // A drag ignores another pointer's moves and lifts.
  pointer(input, 'pointerdown', 100, { pointerId: 7 });
  pointer(doc.body, 'pointermove', 220, { pointerId: 8 });
  pointer(doc.body, 'pointerup', 220, { pointerId: 8 });
  pointer(doc.body, 'pointermove', 120, { pointerId: 7 });
  pointer(doc.body, 'pointerup', 120, { pointerId: 7 });
  assert.deepEqual(events, ['input 50', 'change 50']);
  assert.equal(input.value, '50');
});

test('pointer capture is taken when the browser offers it, and done without when it fails', (t) => {
  const { input, events, pointer, doc } = mount(t);
  const captured = [];
  input.setPointerCapture = (id) => captured.push(id);
  pointer(input, 'pointerdown', 100, { pointerId: 4 });
  assert.deepEqual(captured, [4]);
  pointer(doc.body, 'pointerup', 100, { pointerId: 4 });
  input.setPointerCapture = () => {
    throw new Error('InvalidStateError');
  };
  pointer(input, 'pointerdown', 100, { pointerId: 5 });
  pointer(doc.body, 'pointermove', 220, { pointerId: 5 });
  pointer(doc.body, 'pointerup', 220, { pointerId: 5 });
  assert.deepEqual(events, ['input 100', 'change 100']);
});

test('installing twice follows each drag once', (t) => {
  const { api, input, events, pointer, doc } = mount(t);
  api.installRangeDrag(doc);
  api.installRangeDrag();
  api.installRangeDrag(null);
  pointer(input, 'pointerdown', 100);
  pointer(doc.body, 'pointermove', 120);
  pointer(doc.body, 'pointerup', 120);
  assert.deepEqual(events, ['input 50', 'change 50']);
});
