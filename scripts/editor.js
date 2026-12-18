export const textarea = document.getElementById('input');

export const metrics = {
  paddingTop: 0,
  paddingLeft: 0,
  lineHeight: 1,
  measureFont: '',
  top: 0,
  topStale: true,
};

export const measureCtx = document.createElement('canvas').getContext('2d');

export function cacheTextareaMetrics() {
  const style = getComputedStyle(textarea);
  metrics.paddingTop = parseFloat(style.paddingTop);
  metrics.paddingLeft = parseFloat(style.paddingLeft);
  metrics.lineHeight = parseFloat(style.lineHeight);
  metrics.measureFont = `${style.fontSize} ${style.fontFamily}`;
  metrics.topStale = true;
}

// execCommand keeps the undo stack. Without focus, set the value instead:
// focusing would open the keyboard on a phone.
export function replaceText(start, end, text) {
  if (start === end && text === '') return;
  if (document.activeElement === textarea) {
    textarea.setSelectionRange(start, end);
    const command = text === '' ? 'delete' : 'insertText';
    if (document.execCommand(command, false, text)) return;
  }
  textarea.setRangeText(text, start, end, 'end');
  textarea.dispatchEvent(new Event('input'));
}

export function lineIndexAt(offset) {
  let count = 0;
  const text = textarea.value;
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) count++;
  return count;
}

export function caretLine() {
  return lineIndexAt(textarea.selectionStart);
}

export function lineBounds(index) {
  const text = textarea.value;
  let start = 0;
  for (let i = 0; i < index; i++) {
    const next = text.indexOf('\n', start);
    if (next === -1) return null;
    start = next + 1;
  }
  const nl = text.indexOf('\n', start);
  return { start, end: nl === -1 ? text.length : nl };
}

// Lines never wrap (white-space: pre), so a line is one row
export function offsetFromPoint(clientX, clientY, clamp = false) {
  const rect = textarea.getBoundingClientRect();
  const y = clientY - rect.top - metrics.paddingTop + textarea.scrollTop;
  const x = clientX - rect.left - metrics.paddingLeft + textarea.scrollLeft;
  let index = Math.floor(y / metrics.lineHeight);
  if (clamp) {
    if (index < 0) return 0;
    const lastLine = textarea.value.split('\n').length - 1;
    if (index > lastLine) return textarea.value.length;
  }
  const bounds = index >= 0 && lineBounds(index);
  if (!bounds) return null;
  if (x < 0) return clamp ? bounds.start : null;
  const line = textarea.value.slice(bounds.start, bounds.end);
  measureCtx.font = metrics.measureFont;
  if (x > measureCtx.measureText(line).width) return clamp ? bounds.end : null;
  let lo = 0, hi = line.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (measureCtx.measureText(line.slice(0, mid + 1)).width < x) lo = mid + 1;
    else hi = mid;
  }
  return bounds.start + lo;
}

const RE_NUMBER = /(?<![\w.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/g;

export function numberAt(offset) {
  if (offset == null) return null;
  const text = textarea.value;
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  let lineEnd = text.indexOf('\n', offset);
  if (lineEnd === -1) lineEnd = text.length;
  const line = text.slice(lineStart, lineEnd);
  if (/^\s*(\/\/|"|#)/.test(line)) return null;
  RE_NUMBER.lastIndex = 0;
  for (const m of line.matchAll(RE_NUMBER)) {
    const start = lineStart + m.index;
    const end = start + m[0].length;
    if (offset >= start && offset <= end) return { start, end, text: m[0] };
  }
  return null;
}
