// Hold a number, then drag left or right to change it. Alt+Up/Down nudges the
// number at the caret. A drag only previews; it ends with one edit, so one
// undo removes it.

import { textarea, offsetFromPoint, numberAt, replaceText } from './editor.js';
import { sounds } from './sound.js';

const HOLD_MS = 350;
const MOVE_SLOP_PX = 10;
const PX_PER_STEP = { mouse: 6, touch: 10 };
// Phones send mouse events after a tap
const TOUCH_MOUSE_GAP_MS = 1000;

let preview = () => {};
let commit = () => {};
let session = null;
let hold = null;
let selectAnchor = null;
let lastTouch = 0;

function decimalsOf(text) {
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

function parse(text) {
  return parseFloat(text.replace(/,/g, ''));
}

function format(value, decimals, commas) {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: commas,
  });
}

function nudge(value, delta, decimals) {
  return Math.max(0, Number((value + delta).toFixed(decimals)));
}

// The tens digit of "15" steps by 10
function placeStep(token, offset) {
  const { text } = token;
  let i = Math.min(Math.max(offset - token.start, 0), text.length - 1);
  if (!/\d/.test(text[i])) i = Math.max(i - 1, 0);
  const dot = text.indexOf('.');
  if (dot !== -1 && i > dot) return 10 ** -(i - dot);
  const intEnd = dot === -1 ? text.length : dot;
  return 10 ** text.slice(i + 1, intEnd).replace(/,/g, '').length;
}

function smallestStep(token) {
  return 10 ** -decimalsOf(token.text);
}

function begin(token, step, kind, x) {
  session = {
    ...token,
    original: token.text,
    value: parse(token.text),
    step,
    decimals: decimalsOf(token.text),
    commas: token.text.includes(','),
    acc: 0,
    px: PX_PER_STEP[kind],
    lastX: x,
  };
  document.body.classList.add('is-scrubbing');
  sounds.grab();
}

function move(dx, factor = 1) {
  session.acc += dx;
  const n = Math.trunc(session.acc / session.px);
  if (n === 0) return;
  session.acc -= n * session.px;
  session.value = nudge(session.value, n * session.step * factor, session.decimals);
  const text = format(session.value, session.decimals, session.commas);
  if (text === session.text) return;
  session.text = text;
  sounds.tick(n > 0);
  const { value } = textarea;
  preview(value.slice(0, session.start) + text + value.slice(session.end), session.start);
}

function end() {
  const { start, end, original, text } = session;
  session = null;
  document.body.classList.remove('is-scrubbing');
  if (text === original) {
    preview(null);
    return;
  }
  replaceText(start, end, text);
  commit();
}

function armHold(x, y, fire) {
  cancelHold();
  hold = { x, y, timer: setTimeout(() => { hold = null; fire(); }, HOLD_MS) };
}

function cancelHold() {
  if (hold) clearTimeout(hold.timer);
  hold = null;
}

function movedFromHold(x, y) {
  return Math.hypot(x - hold.x, y - hold.y) > MOVE_SLOP_PX;
}

textarea.addEventListener('touchstart', (e) => {
  lastTouch = performance.now();
  cancelHold();
  if (e.touches.length !== 1) return;
  const { clientX: x, clientY: y } = e.touches[0];
  const token = numberAt(offsetFromPoint(x, y));
  if (token) armHold(x, y, () => begin(token, smallestStep(token), 'touch', x));
}, { passive: true });

textarea.addEventListener('touchmove', (e) => {
  const { clientX: x, clientY: y } = e.touches[0];
  if (session) {
    e.preventDefault();
    move(x - session.lastX);
    session.lastX = x;
  } else if (hold && movedFromHold(x, y)) {
    cancelHold();
  }
}, { passive: false });

function touchEnd(e) {
  cancelHold();
  if (!session) return;
  e.preventDefault();
  end();
}
textarea.addEventListener('touchend', touchEnd, { passive: false });
textarea.addEventListener('touchcancel', touchEnd, { passive: false });

for (const type of ['contextmenu', 'selectstart']) {
  textarea.addEventListener(type, (e) => { if (session) e.preventDefault(); });
}

// A press on a number is handled here, so a hold cannot start a native
// selection: a click places the caret and an early move selects text
textarea.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.detail > 1 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
  if (performance.now() - lastTouch < TOUCH_MOUSE_GAP_MS) return;
  const offset = offsetFromPoint(e.clientX, e.clientY);
  const token = numberAt(offset);
  if (!token) return;
  e.preventDefault();
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(offset, offset);
  selectAnchor = offset;
  armHold(e.clientX, e.clientY, () => {
    selectAnchor = null;
    begin(token, placeStep(token, offset), 'mouse', e.clientX);
  });
});

document.addEventListener('mousemove', (e) => {
  if (session) {
    if (e.buttons) move(e.movementX, e.shiftKey ? 10 : 1);
    return;
  }
  if (selectAnchor === null) return;
  if (hold) {
    if (!movedFromHold(e.clientX, e.clientY)) return;
    cancelHold();
  }
  const offset = offsetFromPoint(e.clientX, e.clientY, true);
  textarea.setSelectionRange(
    Math.min(selectAnchor, offset), Math.max(selectAnchor, offset), offset < selectAnchor ? 'backward' : 'forward');
});

document.addEventListener('mouseup', () => {
  cancelHold();
  selectAnchor = null;
  if (!session) return;
  end();
});

textarea.addEventListener('keydown', (e) => {
  if (!e.altKey || e.metaKey || e.ctrlKey) return;
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  if (textarea.selectionStart !== textarea.selectionEnd) return;
  const caret = textarea.selectionStart;
  const token = numberAt(caret);
  if (!token) return;
  e.preventDefault();
  const decimals = decimalsOf(token.text);
  const sign = e.key === 'ArrowUp' ? 1 : -1;
  const delta = sign * smallestStep(token) * (e.shiftKey ? 10 : 1);
  const text = format(nudge(parse(token.text), delta, decimals), decimals, token.text.includes(','));
  replaceText(token.start, token.end, text);
  // Keep the caret on the same digit, counted from the end
  const pos = Math.max(token.start, token.start + text.length - (token.end - caret));
  textarea.setSelectionRange(pos, pos);
  sounds.tick(sign > 0);
  commit();
});

// preview(text, offset) shows text without saving it, or the saved text when
// text is null. commit() runs after the textarea changes.
export function initScrub(handlers) {
  ({ preview, commit } = handlers);
}
