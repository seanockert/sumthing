import { textarea, replaceText, lineIndexAt } from './editor.js';
import { evaluate } from './evaluator.js';
import { conversionTargets } from './targets.js';
import { sounds } from './sound.js';

const row = document.getElementById('keyRow');
const scroller = row.querySelector('.key-row-scroll');
const COARSE = matchMedia('(pointer: coarse)');
const MAX_SUGGESTIONS = 12;

const KEYS = ['+', '−', '×', '÷', '(', ')', '%', '$', '=', ':', 'in', 'sum'];
const SPACED = new Set(['+', '-', '×', '÷', '=', 'in']);
const RE_ASSIGN = /^\s*([a-zA-Z_]\w*)\s*(?:[=:]|\s+is\s)/;

let onMoveLines = () => {};
let renderPending = false;

function insertKey(label) {
  const key = label === '−' ? '-' : label;
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  const prev = value[start - 1];
  const afterWord = prev !== undefined && !/[\s(]/.test(prev);
  let text = key;
  if (SPACED.has(key)) text = (afterWord ? ' ' : '') + key + ' ';
  else if (key === ':') text = ': ';
  else if (key === '$' || key === '(') text = (afterWord ? ' ' : '') + key;
  replaceText(start, end, text);
}

function beforeCaret() {
  const caret = textarea.selectionStart;
  const value = textarea.value;
  return value.slice(value.lastIndexOf('\n', caret - 1) + 1, caret);
}

function completions(typed, options) {
  const lower = typed.toLowerCase();
  return options
    .filter(o => o.toLowerCase().startsWith(lower) && o.toLowerCase() !== lower)
    .slice(0, MAX_SUGGESTIONS)
    .map(text => ({ text, replace: typed.length }));
}

function suggestions() {
  if (textarea.selectionStart !== textarea.selectionEnd) return [];
  const before = beforeCaret();
  const lineIndex = lineIndexAt(textarea.selectionStart);
  const lines = textarea.value.split('\n').slice(0, lineIndex + 1);

  const conversion = before.match(/^(.*\S)\s+(?:in|to|into|as)\s+([a-z]*)$/i);
  if (conversion) {
    const [, left, partial] = conversion;
    lines[lineIndex] = left;
    return completions(partial, conversionTargets(evaluate(lines.join('\n'))[lineIndex]));
  }

  const word = before.match(/(?<![\w$])([a-zA-Z_]\w*)$/);
  if (word) {
    const names = new Set();
    for (const line of lines.slice(0, -1)) {
      const m = line.match(RE_ASSIGN);
      if (m) names.add(m[1]);
    }
    return completions(word[1], [...names]);
  }
  return [];
}

function button(label, className, run) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.tabIndex = -1;
  btn.className = className;
  btn.textContent = label;
  btn.addEventListener('click', run);
  return btn;
}

function render() {
  renderPending = false;
  const items = [];
  if (textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).includes('\n')) {
    items.push(button('Move to new sheet', 'key key-action', () => onMoveLines()));
  }
  for (const s of suggestions()) {
    items.push(button(s.text, 'key key-suggestion', () => {
      const caret = textarea.selectionStart;
      replaceText(caret - s.replace, caret, s.text);
    }));
  }
  for (const key of KEYS) {
    items.push(button(key, 'key', () => insertKey(key)));
  }
  scroller.replaceChildren(...items);
}

function scheduleRender() {
  if (!row.classList.contains('visible') || renderPending) return;
  renderPending = true;
  requestAnimationFrame(render);
}

// iOS keeps the layout viewport when the keyboard opens, so lift the row above it
function place() {
  const vv = window.visualViewport;
  if (!vv) return;
  const covered = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
  row.style.transform = `translateY(${-covered}px)`;
}

function setVisible(visible) {
  row.classList.toggle('visible', visible);
  document.body.classList.toggle('has-key-row', visible);
  if (visible) {
    place();
    scheduleRender();
  }
}

export function initKeyRow(handlers) {
  onMoveLines = handlers.onMoveLines;

  // Keep focus, and the keyboard, in the textarea
  row.addEventListener('pointerdown', (e) => e.preventDefault());
  row.addEventListener('mousedown', (e) => e.preventDefault());

  row.querySelector('[data-command="undo"]').addEventListener('click', () => {
    document.execCommand('undo');
    sounds.undo();
  });
  row.querySelector('[data-command="redo"]').addEventListener('click', () => {
    document.execCommand('redo');
    sounds.undo();
  });

  textarea.addEventListener('focus', () => setVisible(COARSE.matches));
  textarea.addEventListener('blur', () => setVisible(false));
  textarea.addEventListener('input', scheduleRender);
  document.addEventListener('selectionchange', scheduleRender);
  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
}
