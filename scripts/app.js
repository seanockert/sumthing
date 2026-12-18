import { evaluate, getGrammarAndSemantics } from './evaluator.js';
import { formatResult } from './formatter.js';
import { highlightAll } from './highlighter.js';
import { fetchRates, getDefaultCurrencyCode } from './currency.js';
import { initTypingDemo } from './typing-demo.js';
import {
  textarea, metrics, measureCtx, cacheTextareaMetrics, replaceText, caretLine, lineIndexAt,
} from './editor.js';
import { sounds, isSoundOn, setSoundOn } from './sound.js';
import { initScrub } from './scrub.js';
import { initKeyRow } from './keyrow.js';
import { initResultMenu, takeSuppressedClick } from './result-menu.js';

const SHEETS_KEY = 'sumthing';
const THEME_KEY = 'sumthing_theme';
const INTRO_KEY = 'sumthing_intro';
const DEBOUNCE_MS = 300;
const TOAST_MS = 1200;
const UNDO_TOAST_MS = 5000;
const TWO_FINGER_TAP_MS = 300;
// Plain base64url has no ".", so this prefix marks a compressed link
const ZIP_PREFIX = 'z.';

const DEFAULT_INPUT = `Convert units
5km in miles
1.5tbsp in grams
2 cups in ml
How many cups in 1500 ml
1 gallon in l
68f to c
64mph in km/h
10 kn in meters per second

Add different units
20kg plus 1900g

Define values to reuse
days = 15

Define some variables
food: $12 x days
transport: $3.50 x days

Add up all the above
sum

Percentages
32% off $429
34/78 in percent

Or compound interest
$4000.22 at 3% pa

Convert currencies
1000 JPY in AUD

Prices per unit and time sheets
$4.50/kg * 300g
9am to 5:30pm

Dates and timezones
5 days from now
days until 25 Dec
3pm in Tokyo
15:30 GMT in AEST`;

const highlightLayer = document.getElementById('highlight');
const highlightInner = document.createElement('div');
const outputContainer = document.getElementById('output');
const toast = document.getElementById('toast');
const toastText = toast.querySelector('.toast-text');
const toastAction = toast.querySelector('.toast-action');
const themeToggle = document.getElementById('themeToggle');
const soundToggle = document.getElementById('soundToggle');
const addSheetBtn = document.getElementById('addSheet');
const shareSheetBtn = document.getElementById('shareSheet');
const sheetBar = document.getElementById('sheetBar');
const introDialog = document.getElementById('intro');
const helpDialog = document.getElementById('help');
const helpBtn = document.getElementById('helpBtn');
const typingDemo = document.getElementById('typingDemo');
const heading = document.querySelector('h1');
const MOBILE_BP = 640;
const COARSE = matchMedia('(pointer: coarse)');

highlightLayer.appendChild(highlightInner);

function toBase64Url(bytes) {
  const binary = Array.from(bytes, b => String.fromCharCode(b)).join('');
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded) {
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function pipeBytes(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function encodeContent(text) {
  const bytes = new TextEncoder().encode(text);
  const plain = toBase64Url(bytes);
  if (typeof CompressionStream === 'undefined') return plain;
  try {
    const zipped = ZIP_PREFIX + toBase64Url(await pipeBytes(bytes, new CompressionStream('deflate-raw')));
    return zipped.length < plain.length ? zipped : plain;
  } catch {
    return plain;
  }
}

async function decodeContent(encoded) {
  if (encoded.startsWith(ZIP_PREFIX)) {
    const bytes = await pipeBytes(fromBase64Url(encoded.slice(ZIP_PREFIX.length)), new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(bytes);
  }
  return new TextDecoder().decode(fromBase64Url(encoded));
}

const state = {
  debounceTimer: null,
  rafPending: false,
  scrollRafPending: false,
  isMobile: window.innerWidth <= MOBILE_BP,
  toastTimer: null,
  activeResultLine: null,
  sheets: [],
  activeSheetId: null,
  results: [],
  caretLine: -1,
  previewText: null,
  dirty: false,
  hashContent: null,
  hashSeq: 0,
};

const HAS_FIELD_SIZING = CSS.supports('field-sizing', 'content');

function nextId() {
  const used = new Set(state.sheets.map(s => s.id));
  let id = 1;
  while (used.has(id)) id++;
  return id;
}

async function loadSheets() {
  const raw = localStorage.getItem(SHEETS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      let needsMigration = parsed.some(s => typeof s.id !== 'number');
      if (needsMigration) parsed.forEach((s, i) => { s.id = i + 1; });
      state.sheets = parsed;
      if (needsMigration) saveSheets();
    } catch {
      state.sheets = [];
    }
  }

  const hash = location.hash.slice(1);
  if (hash) {
    try {
      const content = await decodeContent(hash);
      const existing = state.sheets.find(s => s.content === content);
      if (existing) {
        state.activeSheetId = existing.id;
        return;
      }
      const sheet = { id: nextId(), content, lastEdited: Date.now() };
      state.sheets.push(sheet);
      state.activeSheetId = sheet.id;
      saveSheets();
      return;
    } catch {}
  }

  if (state.sheets.length) {
    state.activeSheetId = state.sheets[0].id;
    return;
  }

  const sheet = { id: 1, content: DEFAULT_INPUT, lastEdited: Date.now() };
  state.sheets = [sheet];
  state.activeSheetId = sheet.id;
  saveSheets();
}

function saveSheets() {
  // Storage can be full or blocked; the sheet stays in the URL hash either way
  try {
    localStorage.setItem(SHEETS_KEY, JSON.stringify(state.sheets));
  } catch {}
  syncHash();
}

async function syncHash() {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const content = sheet.content;
  const seq = ++state.hashSeq;
  const target = '#' + await encodeContent(content);
  // A later save won the race
  if (seq !== state.hashSeq) return;
  state.hashContent = content;
  if (location.hash !== target) {
    history.replaceState(null, '', target);
  }
}

function getActiveSheet() {
  return state.sheets.find(s => s.id === state.activeSheetId);
}

function sortedInactiveSheets() {
  return state.sheets
    .filter(s => s.id !== state.activeSheetId)
    .sort((a, b) => b.lastEdited - a.lastEdited);
}

function currentText() {
  return state.previewText ?? textarea.value;
}

function syncVisuals() {
  if (state.rafPending) return;
  state.rafPending = true;
  requestAnimationFrame(() => {
    const focused = document.activeElement === textarea;
    highlightInner.innerHTML = highlightAll(currentText(), focused ? state.caretLine : -1);
    autoResize();
    state.rafPending = false;
  });
}

function sheetTotal(results) {
  for (let i = results.length - 1; i >= 0; i--) {
    if (results[i]?.sources) return formatResult(results[i]);
  }
  return '';
}

function evalAndRender({ animate = false, skipLine = state.caretLine } = {}) {
  const results = evaluate(currentText());
  state.results = results;
  renderOutput(results, animate, skipLine);
  updateRelated();
  updateMobilePadding();
  const sheet = getActiveSheet();
  if (sheet) sheet.total = sheetTotal(results);
}

function saveActiveSheet() {
  const sheet = getActiveSheet();
  if (!sheet) return;
  state.dirty = false;
  if (sheet.content === textarea.value) return;
  sheet.content = textarea.value;
  sheet.lastEdited = Date.now();
  saveSheets();
}

function evalAndSave() {
  clearTimeout(state.debounceTimer);
  evalAndRender({ animate: true });
  saveActiveSheet();
  renderSheetBar();
}

function updateMobilePadding() {
  if (!state.isMobile) {
    textarea.style.paddingRight = '';
    return;
  }

  if (!metrics.measureFont) {
    const style = getComputedStyle(textarea);
    metrics.measureFont = `${style.fontSize} ${style.fontFamily}`;
  }
  measureCtx.font = metrics.measureFont;

  const containerWidth = textarea.parentElement.clientWidth;
  let maxOverlap = 0;
  let maxLineWidth = 0;

  textarea.value.split('\n').forEach((line, i) => {
    const textWidth = measureCtx.measureText(line).width;
    if (textWidth > maxLineWidth) maxLineWidth = textWidth;
    const resultEl = outputContainer.children[i];
    if (!resultEl?.firstChild) return;
    const overlap = textWidth + metrics.paddingLeft + resultEl.offsetWidth - containerWidth;
    if (overlap > maxOverlap) maxOverlap = overlap;
  });

  if (maxOverlap > 0) {
    const naturalScroll = maxLineWidth + metrics.paddingLeft - containerWidth;
    const needed = maxOverlap + 16 - naturalScroll;
    textarea.style.paddingRight = needed > 0 ? needed + 'px' : '';
  } else {
    textarea.style.paddingRight = '';
  }
}

function flash(el) {
  el.classList.remove('changed');
  void el.offsetWidth;
  el.classList.add('changed');
}

function renderOutput(results, animate, skipLine) {
  const existing = outputContainer.children;

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    const formatted = formatResult(res);
    let div = existing[i];
    if (!div) {
      div = document.createElement('div');
      div.className = 'result-line';
      outputContainer.appendChild(div);
    }
    let btn = div.firstChild;
    if (!formatted && !res?.error) {
      if (btn) div.textContent = '';
      continue;
    }
    if (!btn) {
      btn = document.createElement('button');
      div.appendChild(btn);
    }
    if (res?.error) {
      btn.className = 'result-error';
      btn.title = res.error.replace(/`([^`]*)`/g, '"$1"');
      btn.dataset.error = res.error;
      if (btn.textContent !== '?') btn.textContent = '?';
      continue;
    }
    btn.className = 'result-value';
    btn.title = 'Click to copy. Hold or right-click for more';
    if (btn.textContent !== formatted) {
      const changed = btn.textContent !== '' && btn.textContent !== '?';
      btn.textContent = formatted;
      if (animate && changed && i !== skipLine) flash(btn);
    }
  }

  while (existing.length > results.length) {
    outputContainer.removeChild(outputContainer.lastChild);
  }
}

function updateRelated() {
  const focused = document.activeElement === textarea;
  const line = focused ? state.caretLine : -1;
  const res = state.results[line];
  const related = new Set([...(res?.sources || []), ...(res?.uses || [])]);
  if (line >= 0) {
    state.results.forEach((r, j) => { if (r?.uses?.includes(line)) related.add(j); });
  }
  const children = outputContainer.children;
  for (let j = 0; j < children.length; j++) {
    children[j].classList.toggle('related', related.has(j));
    children[j].classList.toggle('is-caret', j === line);
  }
}

// One delegated listener instead of a handler per result
outputContainer.addEventListener('click', (e) => {
  if (takeSuppressedClick()) return;
  const error = e.target.closest('.result-error');
  if (error) {
    sounds.error();
    showToast(error.dataset.error.replace(/`([^`]*)`/g, '"$1"'));
    return;
  }
  const btn = e.target.closest('.result-value');
  if (btn) copyToClipboard(btn.textContent);
});

function autoResize() {
  if (!HAS_FIELD_SIZING) {
    textarea.style.height = 'auto';
    textarea.style.height = textarea.scrollHeight + 'px';
  }
}

function sheetPreview(sheet) {
  const firstLine = (sheet.content || '').split('\n').find(l => l.trim()) || 'Empty sheet';
  const firstLineWithoutComment = firstLine.replace(/^\s*(\/\/|#)\s*/, '');
  return firstLineWithoutComment.slice(0, 50);
}

function renderSheetBar() {
  const inactive = sortedInactiveSheets();
  const existing = sheetBar.children;

  for (let i = 0; i < inactive.length; i++) {
    const sheet = inactive[i];
    if (sheet.total === undefined) sheet.total = sheetTotal(evaluate(sheet.content));
    let tab = existing[i];
    if (!tab) {
      tab = document.createElement('button');
      tab.className = 'sheet-tab';
      sheetBar.appendChild(tab);
    }
    const label = sheetPreview(sheet);
    const key = `${sheet.id}|${label}|${sheet.total}`;
    if (tab.dataset.key !== key) {
      tab.dataset.key = key;
      tab.innerHTML = '';
      tab.appendChild(document.createTextNode(label));
      if (sheet.total) {
        const total = document.createElement('span');
        total.className = 'sheet-total';
        total.textContent = sheet.total;
        tab.appendChild(total);
      }
      const del = document.createElement('button');
      del.className = 'delete-sheet';
      del.innerHTML = '<svg fill="none" stroke="currentColor" stroke-width="1.5" height="16" width="16" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12"/></svg>';
      del.title = 'Delete sheet';
      del.onclick = (e) => { e.stopPropagation(); deleteSheet(sheet.id); };
      tab.appendChild(del);
    }
    tab.onclick = () => switchToSheet(sheet.id);
  }

  while (existing.length > inactive.length) {
    sheetBar.removeChild(sheetBar.lastChild);
  }
}

// Load the active sheet's content into the editor and refresh everything
function showActiveSheet() {
  textarea.value = getActiveSheet().content;
  state.previewText = null;
  state.dirty = false;
  prevLineCount = textarea.value.split('\n').length;
  metrics.topStale = true;
  syncVisuals();
  evalAndRender();
}

function switchToSheet(id) {
  if (id === state.activeSheetId) return;
  saveActiveSheet();
  state.activeSheetId = id;
  showActiveSheet();
  saveSheets();
  renderSheetBar();
  textarea.focus();
}

function addSheet(content = '') {
  saveActiveSheet();
  const sheet = { id: nextId(), content, lastEdited: Date.now() };
  state.sheets.push(sheet);
  state.activeSheetId = sheet.id;
  showActiveSheet();
  saveSheets();
  renderSheetBar();
  textarea.focus();
  sounds.add();
  return sheet;
}

function restoreSheet(sheet, index) {
  if (state.sheets.some(s => s.id === sheet.id)) sheet.id = nextId();
  state.sheets.splice(Math.min(index, state.sheets.length), 0, sheet);
}

async function shareSheet() {
  saveActiveSheet();
  const sheet = getActiveSheet();
  if (!sheet) return;
  const hash = state.hashContent === sheet.content
    ? Promise.resolve(location.hash.slice(1))
    : encodeContent(sheet.content);
  const url = hash.then(h => `${location.origin}${location.pathname}#${h}`);
  if (navigator.share && COARSE.matches) {
    try {
      await navigator.share({ title: sheetPreview(sheet), url: await url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  copyToClipboard(url);
}

function deleteSheet(id) {
  if (state.sheets.length <= 1) return;

  const idx = state.sheets.findIndex(s => s.id === id);
  if (idx === -1) return;
  const [removed] = state.sheets.splice(idx, 1);
  const wasActive = id === state.activeSheetId;

  if (wasActive) {
    const sorted = [...state.sheets].sort((a, b) => b.lastEdited - a.lastEdited);
    state.activeSheetId = sorted[0].id;
    showActiveSheet();
  }

  saveSheets();
  renderSheetBar();
  sounds.remove();

  if (removed.content.trim() === '') return;
  showToast('Sheet deleted', {
    label: 'Undo',
    run: () => {
      restoreSheet(removed, idx);
      if (wasActive) switchToSheet(removed.id);
      saveSheets();
      renderSheetBar();
    },
  });
}

function moveLinesToNewSheet() {
  const { selectionStart, selectionEnd } = textarea;
  if (selectionStart === selectionEnd) {
    showToast('Select the lines to move first');
    return;
  }
  const text = textarea.value;
  const lines = text.split('\n');
  const first = lineIndexAt(selectionStart);
  // A selection ending at a line start does not take that line
  const last = lineIndexAt(text[selectionEnd - 1] === '\n' ? selectionEnd - 1 : selectionEnd);
  const results = evaluate(text);
  const moved = i => i >= first && i <= last;

  // Definitions the lines use, followed through their own uses
  const usedBy = (from, accept) => {
    const found = new Set();
    const stack = from.flatMap(i => results[i]?.uses || []);
    while (stack.length) {
      const d = stack.pop();
      if (!accept(d) || found.has(d)) continue;
      found.add(d);
      stack.push(...(results[d]?.uses || []));
    }
    return found;
  };
  const all = results.map((_, i) => i);
  const needed = usedBy(all.filter(moved), d => !moved(d));
  const kept = usedBy(all.filter(i => !moved(i)), moved);

  const newContent = [
    ...[...needed].sort((a, b) => a - b).map(i => lines[i]),
    ...lines.slice(first, last + 1),
  ].join('\n');
  const source = getActiveSheet();
  const sourceIndex = state.sheets.indexOf(source);
  const before = text;

  textarea.value = lines.filter((_, i) => !moved(i) || kept.has(i)).join('\n');
  const created = addSheet(newContent);

  showToast('Moved to a new sheet', {
    label: 'Undo',
    run: () => {
      state.sheets = state.sheets.filter(s => s !== created && s !== source);
      source.content = before;
      restoreSheet(source, sourceIndex);
      state.activeSheetId = source.id;
      showActiveSheet();
      saveSheets();
      renderSheetBar();
    },
  });
}

function getSelectedLineRange() {
  const text = textarea.value;
  let { selectionStart, selectionEnd } = textarea;
  if (selectionStart === selectionEnd) {
    selectionStart = 0;
    selectionEnd = text.length;
  }
  const start = text.slice(0, selectionStart).split('\n').length - 1;
  const end = text.slice(0, selectionEnd).split('\n').length - 1;
  return { start, end };
}

// The toast confirms the copy, so it shows only when the copy worked.
// Safari allows the write only inside the click, so a promise goes in a ClipboardItem.
async function copyToClipboard(text) {
  try {
    if (typeof text !== 'string' && typeof ClipboardItem !== 'undefined') {
      const blob = text.then(t => new Blob([t], { type: 'text/plain' }));
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    } else {
      await navigator.clipboard.writeText(await text);
    }
    sounds.copy();
    showToast('Copied!');
  } catch {}
}

function showToast(text, action = null) {
  toastText.textContent = text;
  toastAction.hidden = !action;
  toastAction.onclick = action
    ? () => { hideToast(); action.run(); sounds.undo(); }
    : null;
  if (action) toastAction.textContent = action.label;
  toast.classList.add('visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(hideToast, action ? UNDO_TOAST_MS : TOAST_MS);
}

function hideToast() {
  toast.classList.remove('visible');
  toastAction.onclick = null;
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.style.colorScheme = theme;
  localStorage.setItem(THEME_KEY, theme);
}

function initTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  if (saved) {
    applyTheme(saved);
  } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
    applyTheme('dark');
  }
}

themeToggle.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  const isIOS = /iPad|iPhone/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!document.startViewTransition || isIOS) {
    applyTheme(next);
    return;
  }
  document.startViewTransition(() => applyTheme(next));
});

function renderSoundToggle() {
  soundToggle.dataset.on = isSoundOn();
}

soundToggle.addEventListener('click', () => {
  setSoundOn(!isSoundOn());
  renderSoundToggle();
  sounds.copy();
});

// Each line gets its result after a tab. Not a comma: results like "1,000" hold commas
textarea.addEventListener('copy', (e) => {
  const results = evaluate(textarea.value);
  const lines = textarea.value.split('\n');
  const { start, end } = getSelectedLineRange();
  const enriched = lines.map((line, i) => {
    if (i < start || i > end) return line;
    const formatted = formatResult(results[i]);
    return formatted ? `${line}\t${formatted}` : line;
  });
  e.clipboardData.setData('text/plain', enriched.slice(start, end + 1).join('\n'));
  e.preventDefault();
});

textarea.addEventListener('paste', (e) => {
  const pasted = e.clipboardData.getData('text/plain');
  if (!pasted.includes('\t')) return; // no tabs, nothing to strip
  const { grammar } = getGrammarAndSemantics();
  const stripped = pasted.split('\n').map(line => {
    if (!line.includes('\t')) return line;
    const trimmed = line.trim();
    if (!trimmed || grammar.match(trimmed).succeeded()) return line;
    // Line doesn't parse - try stripping from each tab position (right to left)
    for (let i = line.length - 1; i >= 0; i--) {
      if (line[i] !== '\t') continue;
      const candidate = line.slice(0, i);
      if (candidate.trim() && grammar.match(candidate.trim()).succeeded()) return candidate;
    }
    return line;
  }).join('\n');

  if (stripped !== pasted) {
    e.preventDefault();
    replaceText(textarea.selectionStart, textarea.selectionEnd, stripped);
  }
});

let prevLineCount = 0;

textarea.addEventListener('input', () => {
  state.previewText = null;
  state.dirty = true;
  state.caretLine = caretLine();
  syncVisuals();
  metrics.topStale = true;
  const lineCount = textarea.value.split('\n').length;
  clearTimeout(state.debounceTimer);
  if (lineCount !== prevLineCount) {
    prevLineCount = lineCount;
    evalAndSave();
  } else {
    state.debounceTimer = setTimeout(evalAndSave, DEBOUNCE_MS);
  }
});

function onCaretMove() {
  const line = document.activeElement === textarea ? caretLine() : -1;
  if (line === state.caretLine) return;
  state.caretLine = line;
  syncVisuals();
  updateRelated();
}

document.addEventListener('selectionchange', onCaretMove);
textarea.addEventListener('focus', onCaretMove);
textarea.addEventListener('blur', onCaretMove);

textarea.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
    e.preventDefault();
    moveLinesToNewSheet();
  }
});

let twoFinger = null;

textarea.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    const [a, b] = e.touches;
    twoFinger = { time: performance.now(), x: a.clientX + b.clientX, y: a.clientY + b.clientY };
  } else if (e.touches.length > 2) {
    twoFinger = null;
  }
}, { passive: true });

textarea.addEventListener('touchmove', (e) => {
  if (!twoFinger || e.touches.length !== 2) return;
  const [a, b] = e.touches;
  const moved = Math.hypot(a.clientX + b.clientX - twoFinger.x, a.clientY + b.clientY - twoFinger.y);
  if (moved > 20) twoFinger = null;
}, { passive: true });

textarea.addEventListener('touchend', (e) => {
  if (!twoFinger || e.touches.length !== 0) return;
  const quick = performance.now() - twoFinger.time < TWO_FINGER_TAP_MS;
  twoFinger = null;
  if (quick && document.activeElement === textarea && document.execCommand('undo')) sounds.undo();
});

textarea.addEventListener('scroll', () => {
  if (state.scrollRafPending) return;
  state.scrollRafPending = true;
  requestAnimationFrame(() => {
    if (state.isMobile) {
      highlightInner.style.transform = `translate(${-textarea.scrollLeft}px, ${-textarea.scrollTop}px)`;
    } else {
      highlightLayer.scrollTop = textarea.scrollTop;
      highlightLayer.scrollLeft = textarea.scrollLeft;
    }
    state.scrollRafPending = false;
  });
});

textarea.addEventListener('mousemove', (e) => {
  // Reading the rect forces layout, so only re-read it after something moved
  if (metrics.topStale) {
    metrics.top = textarea.getBoundingClientRect().top;
    metrics.topStale = false;
  }
  const y = e.clientY - metrics.top - metrics.paddingTop + textarea.scrollTop;
  const resultLine = outputContainer.children[Math.floor(y / metrics.lineHeight)] || null;
  if (resultLine === state.activeResultLine) return;
  if (state.activeResultLine) state.activeResultLine.classList.remove('active');
  if (resultLine) resultLine.classList.add('active');
  state.activeResultLine = resultLine;
});

textarea.addEventListener('mouseleave', () => {
  if (state.activeResultLine) {
    state.activeResultLine.classList.remove('active');
    state.activeResultLine = null;
  }
});

// Page scroll moves the textarea, so the cached rect top needs re-reading
window.addEventListener('scroll', () => { metrics.topStale = true; }, { passive: true });

// Another tab saved: take its sheets, but unsaved typing here wins
window.addEventListener('storage', (e) => {
  if (e.key !== SHEETS_KEY || !e.newValue) return;
  let incoming;
  try { incoming = JSON.parse(e.newValue); } catch { return; }
  if (!Array.isArray(incoming)) return;
  const active = getActiveSheet();
  if (state.dirty && active) {
    const i = incoming.findIndex(s => s.id === active.id);
    if (i === -1) incoming.push(active);
    else incoming[i] = active;
  }
  state.sheets = incoming;
  if (!getActiveSheet()) {
    if (!state.sheets.length) return;
    state.activeSheetId = [...state.sheets].sort((a, b) => b.lastEdited - a.lastEdited)[0].id;
    showActiveSheet();
  } else if (getActiveSheet().content !== textarea.value) {
    const caret = textarea.selectionStart;
    showActiveSheet();
    textarea.setSelectionRange(caret, caret);
  }
  renderSheetBar();
});

addSheetBtn.addEventListener('click', () => addSheet());
shareSheetBtn.addEventListener('click', shareSheet);

initScrub({
  preview(text, offset) {
    state.previewText = text;
    syncVisuals();
    evalAndRender({ animate: true, skipLine: lineIndexAt(offset) });
  },
  commit() {
    state.previewText = null;
    syncVisuals();
    evalAndSave();
  },
});

initKeyRow({ onMoveLines: moveLinesToNewSheet });

initResultMenu({
  output: outputContainer,
  getResults: () => state.results,
  copy: copyToClipboard,
  commit: evalAndSave,
  opened: () => sounds.grab(),
});

let stopTypingDemo;

// Body scroll lock comes from CSS: body:has(dialog[open])
function showIntro() {
  introDialog.classList.remove('is-entering');
  requestAnimationFrame(() => {
    introDialog.showModal();
    introDialog.classList.add('is-entering');
    stopTypingDemo = initTypingDemo(typingDemo);
  });
}

heading.addEventListener('click', showIntro);

helpBtn.addEventListener('click', () => helpDialog.showModal());
introDialog.addEventListener('close', () => {
  localStorage.setItem(INTRO_KEY, '1');
  introDialog.classList.remove('is-entering');
  if (stopTypingDemo) stopTypingDemo();
});

const eyes = document.querySelectorAll('.m-eye');
const pupils = document.querySelectorAll('.m-eye-pupil');

if (eyes.length && pupils.length) {
  function blinkRandomly() {
    eyes.forEach(eye => eye.classList.add('is-blinking'));
    setTimeout(() => {
      eyes.forEach(eye => eye.classList.remove('is-blinking'));
      setTimeout(blinkRandomly, Math.random() * 4000 + 2000);
    }, 150);
  }

  setTimeout(blinkRandomly, 2000);

  const MAX_RADIUS = 8;
  let pupilRafPending = false;
  let pendingMoveX = 0, pendingMoveY = 0;

  document.addEventListener('mousemove', (e) => {
    let xRatio = ((e.clientX / window.innerWidth) - 0.5) * 2;
    let yRatio = ((e.clientY / window.innerHeight) - 0.5) * 2;
    const distance = Math.sqrt(xRatio * xRatio + yRatio * yRatio);

    if (distance > 1) {
      xRatio /= distance;
      yRatio /= distance;
    }

    pendingMoveX = xRatio * MAX_RADIUS;
    pendingMoveY = yRatio * MAX_RADIUS;

    if (pupilRafPending) return;
    pupilRafPending = true;
    requestAnimationFrame(() => {
      pupils.forEach(pupil => pupil.style.transform = `translate(${pendingMoveX}px, ${pendingMoveY}px)`);
      pupilRafPending = false;
    });
  });
}

async function init() {
  initTheme();
  renderSoundToggle();
  await loadSheets();
  cacheTextareaMetrics();
  showActiveSheet();
  renderSheetBar();
  window.addEventListener('resize', () => {
    state.isMobile = window.innerWidth <= MOBILE_BP;
    if (!state.isMobile) highlightInner.style.transform = '';
    cacheTextareaMetrics();
    updateMobilePadding();
  });
  textarea.focus();

  if (!localStorage.getItem(INTRO_KEY)) {
    showIntro();
  }

  // Warm the ~50ms timezone lookup here, not on the first "$" typed
  getDefaultCurrencyCode();

  const success = await fetchRates();
  if (success) {
    evalAndRender();
    // Totals worked out before the rates loaded may be missing
    state.sheets.forEach(s => { if (s.id !== state.activeSheetId) s.total = undefined; });
    renderSheetBar();
  }
}

init();
