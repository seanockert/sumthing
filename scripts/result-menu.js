import { textarea, lineBounds, replaceText } from './editor.js';
import { evaluate, commentStart } from './evaluator.js';
import { formatResult } from './formatter.js';
import { conversionTargets, stripConversion } from './targets.js';

const HOLD_MS = 450;
const MOVE_SLOP_PX = 10;

const menu = document.getElementById('resultMenu');
let handlers = null;
let holdTimer = null;
let holdStart = null;
let suppressClick = false;

function splitComment(line) {
  const i = commentStart(line);
  return i > 0 ? [line.slice(0, i).trimEnd(), ' ' + line.slice(i)] : [line, ''];
}

function item(label, detail, run) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'menu-item';
  btn.textContent = label;
  if (detail) {
    const small = document.createElement('small');
    small.textContent = detail;
    btn.appendChild(small);
  }
  btn.addEventListener('click', () => {
    close();
    run();
  });
  return btn;
}

function conversions(lineIndex, res) {
  const lines = textarea.value.split('\n').slice(0, lineIndex + 1);
  const [math, comment] = splitComment(lines[lineIndex]);
  // "to" can be part of the math ("9am to 5pm"), so fall back to the whole line
  const bases = [...new Set([stripConversion(math), math])];
  const options = [];
  for (const target of conversionTargets(res)) {
    for (const base of bases) {
      const line = `${base} in ${target}`;
      lines[lineIndex] = line;
      const formatted = formatResult(evaluate(lines.join('\n'))[lineIndex]);
      if (!formatted) continue;
      options.push({ formatted, line: line + comment });
      break;
    }
  }
  return options;
}

function open(button, lineIndex) {
  const res = handlers.getResults()[lineIndex];
  const formatted = formatResult(res);
  if (!formatted) return;

  const items = [
    item('Copy', formatted, () => handlers.copy(formatted)),
    item('Copy number only', null, () => handlers.copy(formatted.replace(/[^\d.\-]/g, ''))),
  ];
  const options = conversions(lineIndex, res);
  if (options.length) {
    const heading = document.createElement('div');
    heading.className = 'menu-heading';
    heading.textContent = 'Show in';
    items.push(heading);
    const grid = document.createElement('div');
    grid.className = 'menu-grid';
    for (const option of options) {
      grid.appendChild(item(option.formatted, null, () => {
        const bounds = lineBounds(lineIndex);
        replaceText(bounds.start, bounds.end, option.line);
        handlers.commit();
      }));
    }
    items.push(grid);
  }
  menu.replaceChildren(...items);
  menu.classList.add('visible');

  const rect = button.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const below = rect.bottom + 4 + menuRect.height < window.innerHeight;
  const top = below ? rect.bottom + 4 : Math.max(4, rect.top - 4 - menuRect.height);
  const left = Math.min(Math.max(4, rect.right - menuRect.width), window.innerWidth - menuRect.width - 4);
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
  handlers.opened?.();
}

export function close() {
  menu.classList.remove('visible');
}

function lineOf(button) {
  return [...handlers.output.children].indexOf(button.parentElement);
}

// A hold that opened the menu must not also copy on click
export function takeSuppressedClick() {
  const value = suppressClick;
  suppressClick = false;
  return value;
}

export function initResultMenu(options) {
  handlers = options;
  const { output } = options;

  output.addEventListener('contextmenu', (e) => {
    const btn = e.target.closest('.result-value');
    if (!btn) return;
    e.preventDefault();
    open(btn, lineOf(btn));
  });

  output.addEventListener('touchstart', (e) => {
    const btn = e.target.closest('.result-value');
    if (!btn || e.touches.length !== 1) return;
    holdStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    holdTimer = setTimeout(() => {
      holdTimer = null;
      suppressClick = true;
      open(btn, lineOf(btn));
    }, HOLD_MS);
  }, { passive: true });

  output.addEventListener('touchmove', (e) => {
    if (!holdTimer) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - holdStart.x, t.clientY - holdStart.y) > MOVE_SLOP_PX) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }, { passive: true });

  output.addEventListener('touchend', () => {
    clearTimeout(holdTimer);
    holdTimer = null;
  });

  document.addEventListener('pointerdown', (e) => {
    if (menu.classList.contains('visible') && !menu.contains(e.target)) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', close, { passive: true });
}
