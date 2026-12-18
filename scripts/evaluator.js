import { grammarSource } from './grammar.js';
import {
  convertCurrency, getDefaultCurrencyCode, resolveSymbol, currencyPrefix, missingRateMessage,
} from './currency.js';
import {
  UNIT_GROUPS, TEMP_CONVERSIONS, UNIT_TO_GROUP, SORTED_UNITS, LENGTH_TO_AREA, normalizeUnit, TZ_MAP,
  unitLabel, CITY_ZONES,
} from './tables.js';

const DEFAULT_ERROR = "Can't work this out";

// Thrown when a line has no sensible value, e.g. "5km + 3kg" or an unknown
// name. evaluate() catches it and returns the message as the line's error.
class NoResult extends Error {
  constructor(message, undefinedName = false) {
    super(message);
    this.undefinedName = undefinedName;
  }
}

function noResult(message = DEFAULT_ERROR) {
  throw new NoResult(message);
}

function convertOrFail(amount, fromCode, toCode) {
  return convertCurrency(amount, fromCode, toCode) ?? noResult(missingRateMessage(fromCode, toCode));
}

function describe(r) {
  if (r.currencyCode) return currencyPrefix(r.currencyCode) || r.currencyCode.toUpperCase();
  if (r.isPercent) return '%';
  if (r.isDate || r.timezone) return 'a date';
  if (r.unit) return unitLabel(r.unit);
  return 'a number';
}

function cantCombine(a, b) {
  noResult(`Can't combine ${describe(a)} and ${describe(b)}`);
}

function toBase(value, unit) {
  const u = normalizeUnit(unit);
  if (TEMP_CONVERSIONS[u]) {
    return { value: TEMP_CONVERSIONS[u].toBase(value), group: 'temperature', unit: u };
  }
  const group = UNIT_TO_GROUP[u];
  if (!group) return { value, group: null, unit: u };
  return { value: value * UNIT_GROUPS[group][u], group };
}

function fromBase(baseValue, targetUnit) {
  const u = normalizeUnit(targetUnit);
  if (TEMP_CONVERSIONS[u]) return TEMP_CONVERSIONS[u].fromBase(baseValue);
  const group = UNIT_TO_GROUP[u];
  if (!group) return baseValue;
  return baseValue / UNIT_GROUPS[group][u];
}

// Pick the largest unit that keeps the display value >= 1
function bestUnit(baseValue, group, preferUnit) {
  if (group === 'temperature') {
    const unit = TEMP_CONVERSIONS[preferUnit] ? preferUnit : 'c';
    return { value: fromBase(baseValue, unit), unit };
  }
  const sorted = SORTED_UNITS[group];
  if (!sorted) return { value: baseValue, unit: null };
  // Conversion-only units keep their own unit: 5 lb + 3 lb is 8 lb, not 3.63 kg
  if (preferUnit && UNIT_TO_GROUP[preferUnit] === group && !sorted.some(([u]) => u === preferUnit)) {
    return { value: fromBase(baseValue, preferUnit), unit: preferUnit };
  }
  for (const [unit, scale] of sorted) {
    const display = baseValue / scale;
    if (Math.abs(display) >= 1) return { value: display, unit };
  }
  const [unit, scale] = sorted[sorted.length - 1];
  return { value: baseValue / scale, unit };
}

function result(value, prefix = '', unit = null, unitGroup = null, currencyCode = null) {
  const r = { value, prefix, unit, unitGroup };
  if (currencyCode) r.currencyCode = currencyCode;
  return r;
}

function percentResult(value) {
  const r = result(value);
  r.isPercent = true;
  return r;
}

// A number with no unit, currency or percent
function isPlain(r) {
  return !r.unitGroup && !r.prefix && !r.isPercent;
}

function dateResult(ms, dateOnly = false) {
  const r = { value: ms, prefix: '', unit: null, unitGroup: null, isDate: true };
  if (dateOnly) r.dateOnly = true;
  return r;
}

function sameKind(val, value) {
  const r = result(value, val.prefix, val.unit, val.unitGroup, val.currencyCode);
  if (val.per) r.per = val.per;
  return r;
}

const DAY_MS = 86400000;

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Whole days, months and years keep month lengths and DST
const CALENDAR_UNITS = { day: ['Date', 1], week: ['Date', 7], month: ['Month', 1], year: ['FullYear', 1] };

function shiftDate(date, qty, sign) {
  if (qty.unitGroup !== 'time') noResult('Add a time to a date, such as 3 days');
  const cal = CALENDAR_UNITS[qty.unit];
  const n = qty.value * (cal ? cal[1] : 1);
  if (cal && Number.isInteger(n)) {
    const d = new Date(date.value);
    d[`set${cal[0]}`](d[`get${cal[0]}`]() + sign * n);
    return dateResult(d.getTime(), date.dateOnly);
  }
  return dateResult(date.value + sign * toBase(qty.value, qty.unit).value * 1000);
}

function combineDates(a, b, subtract) {
  if (a.isDate && b.isDate) {
    if (!subtract) noResult("Can't add two dates");
    const days = (a.value - b.value) / DAY_MS;
    return result(a.dateOnly && b.dateOnly ? Math.round(days) : days, '', 'day', 'time');
  }
  if (a.isDate) return shiftDate(a, b, subtract ? -1 : 1);
  if (subtract) noResult("Can't subtract a date from a time");
  return shiftDate(b, a, 1);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function dateFromParts(day, monthName, yearText) {
  const month = MONTHS.indexOf(monthName.slice(0, 3).toLowerCase());
  const year = yearText.trim() ? Number(yearText) : new Date().getFullYear();
  const d = new Date(year, month, day);
  if (d.getMonth() !== month || d.getDate() !== day) noResult('Not a valid date');
  const r = dateResult(d.getTime(), true);
  if (!yearText.trim()) r.noYear = true;
  return r;
}

// The grammar only lets "M" through in capitals
const SCALES = {
  k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, bn: 1e9, billion: 1e9, trillion: 1e12,
};

function scaleOf(node) {
  return SCALES[node.sourceString.trim().toLowerCase()] ?? 1;
}

const CONSTANTS = new Map([['pi', Math.PI], ['e', Math.E]]);

const KEEP_UNITS = { round: Math.round, floor: Math.floor, ceil: Math.ceil, abs: Math.abs };
const PLAIN_ONLY = { sqrt: Math.sqrt, log: Math.log10, ln: Math.log };

function rateFactor(from, to) {
  if (!from.per || !to.per) noResult("Can't combine a rate with a plain value");
  const group = UNIT_TO_GROUP[to.per];
  if (group !== UNIT_TO_GROUP[from.per]) {
    noResult(`Can't combine /${unitLabel(from.per)} and /${unitLabel(to.per)}`);
  }
  return UNIT_GROUPS[group][to.per] / UNIT_GROUPS[group][from.per];
}

function multiplyRates(a, b) {
  const [rate, other] = a.per ? [a, b] : [b, a];
  if (other.per) noResult("Can't multiply two rates");
  if (isPlain(other)) return { ...rate, value: rate.value * other.value };
  const group = UNIT_TO_GROUP[rate.per];
  if (other.unitGroup === group) {
    const count = toBase(other.value, other.unit).value / UNIT_GROUPS[group][rate.per];
    return result(rate.value * count, rate.prefix, null, 'currency', rate.currencyCode);
  }
  noResult(`Can't multiply a rate by ${describe(other)}`);
}

function convertRate(val, target) {
  if (UNIT_TO_GROUP[target] !== UNIT_TO_GROUP[val.per]) {
    noResult(`Can't convert /${unitLabel(val.per)} to ${unitLabel(target)}`);
  }
  return { ...val, value: val.value * rateFactor(val, { per: target }), per: target };
}

function parseNum(s) {
  return parseFloat(s.replace(/,/g, ''));
}

function mergeUnits(a, b) {
  const aTemp = a.unitGroup === 'temperature';
  const bTemp = b.unitGroup === 'temperature';
  // A plain number added to a temperature shifts it by that many degrees
  if (aTemp || bTemp) {
    if (aTemp && bTemp) {
      return { unitGroup: 'temperature', aBase: toBase(a.value, a.unit).value, bBase: toBase(b.value, b.unit).value };
    }
    if (aTemp && !b.unitGroup) {
      return { unitGroup: 'temperature', aBase: toBase(a.value, a.unit).value, bBase: b.value };
    }
    if (bTemp && !a.unitGroup) {
      return { unitGroup: 'temperature', aBase: a.value, bBase: toBase(b.value, b.unit).value };
    }
    return null;
  }
  if (a.unitGroup && b.unitGroup) {
    if (a.unitGroup !== b.unitGroup) return null;
    return { unitGroup: a.unitGroup, aBase: toBase(a.value, a.unit).value, bBase: toBase(b.value, b.unit).value };
  }
  // A bare number takes on the unit of the other side
  if (a.unitGroup) {
    return { unitGroup: a.unitGroup, aBase: toBase(a.value, a.unit).value, bBase: b.value * UNIT_GROUPS[a.unitGroup][a.unit] };
  }
  if (b.unitGroup) {
    return { unitGroup: b.unitGroup, aBase: a.value * UNIT_GROUPS[b.unitGroup][b.unit], bBase: toBase(b.value, b.unit).value };
  }
  return null;
}

// Puts a and b on one scale: a's currency, or the base unit of their group.
// Different kinds of value ("5km + 3kg", "$5 + 3km") have no common scale.
function align(a, b) {
  if (a.currencyCode || b.currencyCode) {
    if ((!a.currencyCode && a.unitGroup) || (!b.currencyCode && b.unitGroup)) cantCombine(a, b);
    let bValue = a.currencyCode && b.currencyCode && a.currencyCode !== b.currencyCode
      ? convertOrFail(b.value, b.currencyCode, a.currencyCode)
      : b.value;
    if (a.per || b.per) bValue *= rateFactor(b, a);
    return { a: a.value, b: bValue, unitGroup: 'currency', per: a.per };
  }
  const merged = mergeUnits(a, b);
  if (merged) return { a: merged.aBase, b: merged.bBase, unitGroup: merged.unitGroup };
  if (a.unitGroup || b.unitGroup) cantCombine(a, b);
  return { a: a.value, b: b.value, unitGroup: null };
}

function combineResults(a, b, subtract = false) {
  const op = subtract ? (x, y) => x - y : (x, y) => x + y;
  const prefix = a.prefix || b.prefix;
  if (a.isDate || b.isDate) return combineDates(a, b, subtract);
  if (a.isPercent && b.isPercent) return percentResult(op(a.value, b.value));
  const { a: x, b: y, unitGroup, per } = align(a, b);
  if (unitGroup === 'currency') {
    const r = result(op(x, y), prefix, null, 'currency', a.currencyCode || b.currencyCode);
    if (per) r.per = per;
    return r;
  }
  if (unitGroup) {
    const best = bestUnit(op(x, y), unitGroup, a.unit || b.unit);
    return result(best.value, prefix, best.unit, unitGroup);
  }
  return result(op(x, y), prefix);
}

// Negative when a < b
function compareResults(a, b) {
  const { a: x, b: y } = align(a, b);
  return x - y;
}

function multiplyResults(a, b) {
  if (a.per || b.per) return multiplyRates(a, b);
  const prefix = a.prefix || b.prefix;
  // speed x time = distance
  if ((a.unitGroup === 'speed' && b.unitGroup === 'time') ||
      (a.unitGroup === 'time' && b.unitGroup === 'speed')) {
    const spd = a.unitGroup === 'speed' ? a : b;
    const tm = a.unitGroup === 'time' ? a : b;
    const speedKph = toBase(spd.value, spd.unit).value;
    const timeHr = toBase(tm.value, tm.unit).value / 3600;
    return result(speedKph * timeHr, prefix, 'km', 'length');
  }
  // length x length = area, kept in the input unit when both sides agree
  if (a.unitGroup === 'length' && b.unitGroup === 'length') {
    const sqm = toBase(a.value, a.unit).value * toBase(b.value, b.unit).value / 1e6;
    const prefer = a.unit === b.unit ? LENGTH_TO_AREA[a.unit] : null;
    const best = bestUnit(sqm, 'area', prefer);
    return result(best.value, prefix, best.unit, 'area');
  }
  // A percent scaled by a plain number stays a percent: 20% * 2 is 40%
  if ((a.isPercent && (b.isPercent || isPlain(b))) || (b.isPercent && isPlain(a))) {
    return percentResult(a.value * b.value);
  }
  if (a.unitGroup && b.unitGroup) {
    return result(a.value * b.value, prefix, a.unit, a.unitGroup, a.currencyCode);
  }
  return result(a.value * b.value, prefix, a.unit || b.unit, a.unitGroup || b.unitGroup,
    a.currencyCode || b.currencyCode || null);
}

function divideResults(a, b) {
  if (a.per || b.per) {
    if (a.per && isPlain(b)) return { ...a, value: a.value / b.value };
    noResult("Can't divide a rate by that");
  }
  // Only the dividend's currency carries: 100 / $4 is a plain 25
  const prefix = a.prefix;
  if (a.currencyCode && b.currencyCode) {
    if (a.currencyCode !== b.currencyCode) {
      return result(a.value / convertOrFail(b.value, b.currencyCode, a.currencyCode), '');
    }
    return result(a.value / b.value, '');
  }
  if (a.isPercent && isPlain(b)) return percentResult(a.value / b.value);
  if (a.unitGroup && a.unitGroup === b.unitGroup) {
    const merged = mergeUnits(a, b);
    return result(merged.aBase / merged.bBase, prefix);
  }
  // distance / speed = time, distance / time = speed
  if (a.unitGroup === 'length' && b.unitGroup === 'speed') {
    const lengthKm = toBase(a.value, a.unit).value / 1000000;
    return result(lengthKm / toBase(b.value, b.unit).value, prefix, 'hr', 'time');
  }
  if (a.unitGroup === 'length' && b.unitGroup === 'time') {
    const lengthKm = toBase(a.value, a.unit).value / 1000000;
    const timeHr = toBase(b.value, b.unit).value / 3600;
    return result(lengthKm / timeHr, prefix, 'kph', 'speed');
  }
  return result(a.value / b.value, prefix, a.unit, a.unitGroup, a.currencyCode);
}

export class State {
  constructor() {
    this.variables = new Map();
    this.defs = new Map();
    this.sumAccumulator = [];
    this.plain = [];
    this.previousResult = null;
    this.startLine(0);
  }

  startLine(line) {
    this.line = line;
    this.uses = new Set();
    this.lineKind = null;
  }

  setVariable(name, type, res) {
    this.variables.set(name, { type, ...res });
    this.defs.set(name, this.line);
    this.lineKind = 'variable';
    if (type === 'variable') this.addEntry(res);
  }

  addEntry(res) {
    this.lineKind = 'variable';
    this.sumAccumulator.push({ res, line: this.line });
  }

  getVariable(name) {
    const v = this.variables.get(name);
    if (!v) return null;
    const { type, ...res } = v;
    return res;
  }

  useVariable(name) {
    const v = this.getVariable(name);
    if (v) this.uses.add(this.defs.get(name));
    return v;
  }

  notePlain(res) {
    if (this.lineKind || res.isDate || res.timezone || !Number.isFinite(res.value)) return;
    this.plain.push({ res, line: this.line });
  }

  // Aggregations consume the entries, so the next one starts fresh
  takeEntries() {
    const entries = this.sumAccumulator.length ? this.sumAccumulator : this.plain;
    this.sumAccumulator = [];
    this.plain = [];
    this.lineKind = 'aggregation';
    return entries;
  }

  // Same rules as "+": 5km and 500m sum to 5.5 km, and currencies convert
  // into the first one
  computeSum() { return this.sumOf(this.takeEntries()); }

  sumOf(entries) {
    const total = entries.length ? entries.map(e => e.res).reduce((a, b) => combineResults(a, b)) : result(0);
    return { ...total, sources: entries.map(e => e.line) };
  }

  computeAverage() {
    const entries = this.takeEntries();
    const total = this.sumOf(entries);
    return entries.length ? { ...total, value: total.value / entries.length } : total;
  }

  computeMin() { return this.pick((a, b) => compareResults(a, b) < 0); }
  computeMax() { return this.pick((a, b) => compareResults(a, b) > 0); }

  // The entry that wins against all others, in its own unit
  pick(isBetter) {
    const entries = this.takeEntries();
    if (!entries.length) return { ...result(0), sources: [] };
    const best = entries.reduce((b, e) => (isBetter(e.res, b.res) ? e : b));
    return { ...best.res, sources: entries.map(e => e.line) };
  }

  computeCount() {
    const entries = this.takeEntries();
    return { ...result(entries.length), sources: entries.map(e => e.line) };
  }

  // A line built on prev is not a plain value for the next sum
  getPrevious() {
    this.lineKind = 'aggregation';
    if (!this.previousResult) return result(0);
    const { sources, ...res } = this.previousResult;
    return res;
  }
}

function timezoneResult(date, tzLabel, ianaZone) {
  return { value: date.getTime(), prefix: '', unit: null, unitGroup: null, timezone: { label: tzLabel, iana: ianaZone } };
}

const tzPartsCache = new Map();

function getTzParts(tz) {
  let fmt = tzPartsCache.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    tzPartsCache.set(tz, fmt);
  }
  return fmt;
}

// Wall-clock time in a zone, as a UTC timestamp — used to derive that zone's offset
function zoneWallClockMs(date, tz) {
  const parts = {};
  for (const p of getTzParts(tz).formatToParts(date)) parts[p.type] = p.value;
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day,
    +parts.hour % 24, +parts.minute, +parts.second);
}

// Interpret hours:minutes as today's wall clock in sourceIana, return the real instant
function buildDateFromTime(hours, minutes, sourceIana) {
  const now = new Date();
  const offset = zoneWallClockMs(now, sourceIana) - zoneWallClockMs(now, 'UTC');
  const parts = {};
  for (const p of getTzParts(sourceIana).formatToParts(now)) parts[p.type] = p.value;
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, hours, minutes, 0);
  return new Date(wall - offset);
}

function resolveZone(node) {
  const text = node.sourceString.trim();
  const abbreviation = text.toUpperCase();
  if (TZ_MAP[abbreviation]) return { label: abbreviation, iana: TZ_MAP[abbreviation] };
  const city = CITY_ZONES.get(text.toLowerCase());
  return { label: city.name, iana: city.zone };
}

function compound(principal, annualRate, years, frequency = 12) {
  const r = annualRate / 100;
  return principal * Math.pow(1 + r / frequency, frequency * years);
}

const FREQUENCIES = { monthly: 12, quarterly: 4, annually: 1, yearly: 1, daily: 365, weekly: 52 };

// Bare durations are years
function durationYears(val) {
  if (val.unitGroup !== 'time') return val.value;
  return toBase(val.value, val.unit).value / UNIT_GROUPS.time.year;
}

function evalCompound(state, expr, durationExpr, rate, freqWord) {
  const val = expr.eval(state);
  const years = durationYears(durationExpr.eval(state));
  const frequency = FREQUENCIES[freqWord.sourceString.trim().toLowerCase()] || 12;
  const accumulated = compound(val.value, parseNum(rate.sourceString), years, frequency);
  return result(accumulated, val.prefix, val.unit, val.unitGroup, val.currencyCode);
}

function convertUnits(val, targetUnitStr) {
  const target = normalizeUnit(targetUnitStr);
  if (val.per) return convertRate(val, target);
  const group = UNIT_TO_GROUP[target];
  if (group && isPlain(val) && !val.isDate && !val.timezone) return result(val.value, '', target, group);
  // Same group, or volume <-> mass via water density (1ml = 1g)
  const convertible = group && (group === val.unitGroup ||
    (val.unitGroup === 'volume' && group === 'mass') ||
    (val.unitGroup === 'mass' && group === 'volume'));
  if (!convertible) noResult(`Can't convert ${describe(val)} to ${unitLabel(target)}`);
  return result(fromBase(toBase(val.value, val.unit).value, target), val.prefix, target, group);
}

function evalCurrencyConversion(val, targetCodeNode) {
  const toCode = targetCodeNode.sourceString.trim().toLowerCase();
  if (!val.currencyCode && !isPlain(val)) noResult(`Can't convert ${describe(val)} to ${toCode.toUpperCase()}`);
  const fromCode = val.currencyCode || getDefaultCurrencyCode();
  const r = result(convertOrFail(val.value, fromCode, toCode), currencyPrefix(toCode), null, 'currency', toCode);
  if (val.per) r.per = val.per;
  return r;
}

function normalizeAmPm(h, period) {
  if (h < 1 || h > 12) noResult('Not a valid time');
  if (period.toLowerCase() === 'pm' && h !== 12) return h + 12;
  if (period.toLowerCase() === 'am' && h === 12) return 0;
  return h;
}

function clockTime(hours, minutes) {
  if (hours > 23 || minutes > 59) noResult('Not a valid time');
  return { hours, minutes };
}

// Seconds-based offset for "x from now" / "x ago"
function offsetMs(val) {
  const secs = val.unitGroup === 'time' ? toBase(val.value, val.unit).value : val.value;
  return secs * 1000;
}

let _grammar = null;
let _semantics = null;

export function getGrammarAndSemantics() {
  if (_grammar) return { grammar: _grammar, semantics: _semantics };

  _grammar = ohm.grammar(grammarSource);
  _semantics = _grammar.createSemantics().addOperation('eval(state)', {

    // --- Percentage queries ---
    PercentQuery_whatPercentOf(value, _is, _what, _pct, _of, total) {
      const s = this.args.state;
      const { a: v, b: t } = align(value.eval(s), total.eval(s));
      if (t === 0) return result(0, '', '%', null);
      return result((v / t) * 100, '', '%', null);
    },
    PercentQuery_isPercentOfWhat(knownResult, _is, pctExpr, _of, _what) {
      const s = this.args.state;
      const r = knownResult.eval(s);
      const p = pctExpr.eval(s);
      if (p.value === 0) return result(0, r.prefix);
      return result(r.value / p.value, r.prefix, r.unit, r.unitGroup, r.currencyCode);
    },
    PercentQuery_percentChange(from, _to, to, _is, _what, _pct) {
      const s = this.args.state;
      const { a: t, b: f } = align(to.eval(s), from.eval(s));
      if (f === 0) return result(0, '', '%', null);
      return result(((t - f) / f) * 100, '', '%', null);
    },
    PercentQuery_isPercentOffWhat(knownResult, _is, pctExpr, _off, _what) {
      const s = this.args.state;
      const r = knownResult.eval(s);
      const p = pctExpr.eval(s);
      // "30 is 25 off what" has no meaning without the %
      if (!p.isPercent) noResult();
      const factor = 1 - p.value;
      if (factor === 0) return result(0, r.prefix);
      return result(r.value / factor, r.prefix, r.unit, r.unitGroup, r.currencyCode);
    },

    Calculation_inPercent(expr, _inKw, _aKw, _pctWord) {
      return result(expr.eval(this.args.state).value * 100, '', '%', null);
    },
    Calculation_asPercent(expr, _asKw, _aKw, _pctWord) {
      return result(expr.eval(this.args.state).value * 100, '', '%', null);
    },
    Calculation_inCurrency(expr, _inKw, targetCode) {
      return evalCurrencyConversion(expr.eval(this.args.state), targetCode);
    },
    Calculation_toCurrency(expr, _toKw, targetCode) {
      return evalCurrencyConversion(expr.eval(this.args.state), targetCode);
    },
    Calculation_intoCurrency(expr, _intoKw, targetCode) {
      return evalCurrencyConversion(expr.eval(this.args.state), targetCode);
    },
    Calculation_asCurrency(expr, _asKw, targetCode) {
      return evalCurrencyConversion(expr.eval(this.args.state), targetCode);
    },
    Calculation_conversion(expr, _inKw, targetUnit) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },
    Calculation_toConversion(expr, _toKw, targetUnit) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },
    Calculation_intoConversion(expr, _intoKw, targetUnit) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },
    Calculation_asConversion(expr, _asKw, targetUnit) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },
    Calculation_rateConversion(expr, _convKw, _sep, targetUnit) {
      const val = expr.eval(this.args.state);
      if (!val.per) noResult('Only a rate converts to a per unit');
      return convertUnits(val, targetUnit.sourceString);
    },
    Calculation_until(unit, _untilKw, expr) {
      const target = expr.eval(this.args.state);
      const name = normalizeUnit(unit.sourceString);
      if (!target.isDate || UNIT_TO_GROUP[name] !== 'time') noResult('Use a time unit and a date, such as days until 25 Dec');
      const from = target.dateOnly ? startOfToday() : Date.now();
      if (target.noYear && target.value < from) {
        const next = new Date(target.value);
        next.setFullYear(next.getFullYear() + 1);
        target.value = next.getTime();
      }
      return result(fromBase((target.value - from) / 1000, name), '', name, 'time');
    },
    Calculation_howManyConversion(_howKw, _manyKw, targetUnit, _inKw, expr) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },
    Calculation_reverseConversion(targetUnit, _inKw, expr) {
      return convertUnits(expr.eval(this.args.state), targetUnit.sourceString);
    },

    // --- Relative time ---
    RelativeTime_future(expr, _fromKw, _nowKw) {
      return dateResult(Date.now() + offsetMs(expr.eval(this.args.state)));
    },
    RelativeTime_past(expr, _agoKw) {
      return dateResult(Date.now() - offsetMs(expr.eval(this.args.state)));
    },

    // --- Timezone conversion ---
    TimezoneConversion_convert(timeLit, srcTz, _inKw, tgtTz) {
      const { hours, minutes } = timeLit.eval(this.args.state);
      const target = resolveZone(tgtTz);
      return timezoneResult(buildDateFromTime(hours, minutes, resolveZone(srcTz).iana), target.label, target.iana);
    },
    TimezoneConversion_convertLocal(timeLit, _inKw, tgtTz) {
      const { hours, minutes } = timeLit.eval(this.args.state);
      const target = resolveZone(tgtTz);
      const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return timezoneResult(buildDateFromTime(hours, minutes, local), target.label, target.iana);
    },
    TimezoneConversion_nowInTz(_dateKw, _inKw, tgtTz) {
      const target = resolveZone(tgtTz);
      return timezoneResult(new Date(), target.label, target.iana);
    },
    timeLiteral_colonAmPm(hourNum, _colon, minNum, ampmNode) {
      return clockTime(normalizeAmPm(parseInt(hourNum.sourceString), ampmNode.sourceString), parseInt(minNum.sourceString));
    },
    timeLiteral_colon24(hourNum, _colon, minNum) {
      return clockTime(parseInt(hourNum.sourceString), parseInt(minNum.sourceString));
    },
    timeLiteral_bareAmPm(hourNum, ampmNode) {
      return clockTime(normalizeAmPm(parseInt(hourNum.sourceString), ampmNode.sourceString), 0);
    },

    // --- Arithmetic ---
    Expression_add(left, op, right) {
      const s = this.args.state;
      const l = left.eval(s);
      const r = right.eval(s);
      const opStr = op.sourceString.trim();
      const isSub = opStr === '-' || opStr === 'minus' || opStr === 'without';
      // Percent modifier: X + 30% = X * 1.3, X - 30% = X * 0.7
      if (r.isPercent && !l.isPercent) {
        return sameKind(l, l.value * (isSub ? 1 - r.value : 1 + r.value));
      }
      return combineResults(l, r, isSub);
    },

    Term_mul(left, op, right) {
      const s = this.args.state;
      const l = left.eval(s);
      const r = right.eval(s);
      const opStr = op.sourceString.trim().replace(/\s+/g, ' ').toLowerCase();
      if (opStr === 'mod') {
        if (!isPlain(r)) noResult('mod needs a plain number');
        return { ...l, value: l.value % r.value };
      }
      const isDiv = opStr === '/' || opStr === '÷' || opStr === 'divided by' || opStr === 'divided';
      return isDiv ? divideResults(l, r) : multiplyResults(l, r);
    },

    Power_pow(base, _, exp) {
      const s = this.args.state;
      const b = base.eval(s);
      return result(Math.pow(b.value, exp.eval(s).value), b.prefix, b.unit, b.unitGroup, b.currencyCode);
    },

    Factor_neg(_minus, factor) {
      const v = factor.eval(this.args.state);
      return { ...v, value: -v.value };
    },
    Factor_paren(_open, expr, _close) {
      return expr.eval(this.args.state);
    },

    // --- Functions ---
    FunctionCall(fn, _open, expr, _close) {
      const v = expr.eval(this.args.state);
      const name = fn.sourceString.trim().toLowerCase();
      if (KEEP_UNITS[name]) return { ...v, value: KEEP_UNITS[name](v.value) };
      if (!isPlain(v)) noResult(`${name} needs a plain number`);
      return result(PLAIN_ONLY[name](v.value));
    },

    // --- Currency ---
    // Symbol ignored: the code wins
    CurrencyWithCode(_symbol, num, scale, codeNode) {
      const val = parseNum(num.sourceString) * scaleOf(scale);
      const code = codeNode.sourceString.trim().toLowerCase();
      return result(val, currencyPrefix(code), null, 'currency', code);
    },

    Currency(symbol, num, scale) {
      const val = parseNum(num.sourceString) * scaleOf(scale);
      const code = resolveSymbol(symbol.sourceString);
      return result(val, currencyPrefix(code), null, 'currency', code);
    },

    // --- Numbers ---
    NumberLit(num, scale) {
      return result(parseNum(num.sourceString) * scaleOf(scale));
    },

    // --- Rates ---
    Rate(amount, _sep, unit) {
      const s = this.args.state;
      const base = amount.eval(s);
      const name = unit.sourceString.trim();
      // "$1000/days" with days defined divides by the variable
      if (s.variables.has(name)) return divideResults(base, s.useVariable(name));
      const per = normalizeUnit(name);
      if (!UNIT_GROUPS[UNIT_TO_GROUP[per]]) noResult(`Can't price per ${name}`);
      return { ...base, per };
    },

    // --- Times and dates ---
    TimeSpan(from, _toKw, to) {
      const s = this.args.state;
      const a = from.eval(s);
      const b = to.eval(s);
      const minutes = (b.hours * 60 + b.minutes - a.hours * 60 - a.minutes + 1440) % 1440;
      return result(minutes / 60, '', 'hr', 'time');
    },
    dateLit_dmy(day, _gap, month, year) {
      return dateFromParts(Number(day.sourceString), month.sourceString, year.sourceString);
    },
    dateLit_mdy(month, _gap, day, year) {
      return dateFromParts(Number(day.sourceString), month.sourceString, year.sourceString);
    },
    DateRef(kw) {
      return kw.sourceString.trim().toLowerCase() === 'now' ? dateResult(Date.now()) : dateResult(startOfToday(), true);
    },

    // --- Quantities (units) ---
    Quantity_simple(num, suffix) {
      const unit = normalizeUnit(suffix.sourceString);
      return result(parseNum(num.sourceString), '', unit, UNIT_TO_GROUP[unit] || null);
    },

    fracQuantity(num1, _slash, num2, suffix) {
      const unit = normalizeUnit(suffix.sourceString);
      const raw = parseNum(num1.sourceString) / parseNum(num2.sourceString);
      return result(raw, '', unit, UNIT_TO_GROUP[unit] || null);
    },

    // --- Bare percent (modifier) ---
    Percent(num, _pct) {
      const r = result(parseNum(num.sourceString) / 100);
      r.isPercent = true;
      return r;
    },

    // --- Percentages ---
    PercentOf(num, _pct, _of, expr) {
      const p = parseNum(num.sourceString);
      const val = expr.eval(this.args.state);
      return sameKind(val, p / 100 * val.value);
    },

    PercentOff(num, _pct, _off, expr) {
      const p = parseNum(num.sourceString);
      const val = expr.eval(this.args.state);
      return sameKind(val, val.value * (1 - p / 100));
    },

    PercentOn(num, _pct, _on, expr) {
      const p = parseNum(num.sourceString);
      const val = expr.eval(this.args.state);
      return sameKind(val, val.value * (1 + p / 100));
    },

    // --- Compound Interest ---
    CompoundInterest_full(expr, _forKw, durationExpr, _atKw, rate, _pct, _compKw, freqWord) {
      return evalCompound(this.args.state, expr, durationExpr, rate, freqWord);
    },
    CompoundInterest_rateFirst(expr, _atKw, rate, _pct, _paKw, _compKw, freqWord, _forKw, durationExpr) {
      return evalCompound(this.args.state, expr, durationExpr, rate, freqWord);
    },
    CompoundInterest_simple(expr, _atKw, rate, _pct, _paKw) {
      const val = expr.eval(this.args.state);
      const accumulated = compound(val.value, parseNum(rate.sourceString), 1, 12);
      return result(accumulated, val.prefix, val.unit, val.unitGroup, val.currencyCode);
    },

    // --- Variables ---
    Variable(name, op, expr) {
      const s = this.args.state;
      const val = expr.eval(s);
      const type = op.sourceString.trim() === '=' ? 'constant' : 'variable';
      s.setVariable(name.sourceString.trim(), type, val);
      return val;
    },

    Label(_label, _colon, expr, _end) {
      const s = this.args.state;
      const val = expr.eval(s);
      s.addEntry(val);
      return val;
    },

    VariableRef(name) {
      const key = name.sourceString.trim();
      const val = this.args.state.useVariable(key);
      if (val) return val;
      if (CONSTANTS.has(key)) return result(CONSTANTS.get(key));
      throw new NoResult(`\`${key}\` is not defined`, true);
    },

    // --- Aggregation ---
    Sum(_kw) { return this.args.state.computeSum(); },
    Prev(_kw) { return this.args.state.getPrevious(); },
    Average(_kw) { return this.args.state.computeAverage(); },
    Minimum(_kw) { return this.args.state.computeMin(); },
    Maximum(_kw) { return this.args.state.computeMax(); },
    Count(_kw) { return this.args.state.computeCount(); },

    // --- Date/Time ---
    DateTime(_kw, _end) { return dateResult(Date.now()); },

    // --- Non-values: comments, prose, keywords, operators ---
    WordsLine(_chars) { return null; },
    _terminal() { return null; },
    _iter(...children) { return children.map(c => c.eval(this.args.state)); },
    // Single-child rules pass through (Line, Expression, Term, Factor, ...);
    // multi-child lexical rules like keywords and operators carry no value.
    _nonterminal(...children) {
      return children.length === 1 ? children[0].eval(this.args.state) : null;
    },
  });
  _semantics.addOperation('isNote', {
    Line(child) {
      return child.ctorName === 'Comment' || child.ctorName === 'WordsLine';
    },
  });

  return { grammar: _grammar, semantics: _semantics };
}

// Parsing dominates evaluation cost, and most lines are unchanged between
// keystrokes, so cache the match per line. MatchResults are safe to reuse:
// addOperation isn't memoized, so each eval re-runs against fresh state.
const matchCache = new Map();
const MATCH_CACHE_MAX = 1000;

function matchLine(grammar, line) {
  let cached = matchCache.get(line);
  if (cached === undefined) {
    const m = grammar.match(line);
    cached = m.succeeded() ? m : null;
    if (matchCache.size >= MATCH_CACHE_MAX) matchCache.clear();
    matchCache.set(line, cached);
  }
  return cached;
}

// Offset of a "//" comment that is not inside quotes, or -1
export function commentStart(line) {
  let quoted = false;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (!quoted && line[i] === '/' && line[i + 1] === '/') return i;
  }
  return -1;
}

// A line that is only a comment stays whole
function stripComment(line) {
  const i = commentStart(line);
  return i > 0 ? line.slice(0, i).trimEnd() || line : line;
}

function startsSection(line) {
  return line === '---' || line.startsWith('#');
}

const WORDS_ONLY = /^[\p{L}_ .,'!?&]+$/u;

// names: variables that count as defined
export function isNoteLine(line, names = []) {
  const text = stripComment(line.trim());
  if (text === '') return false;
  if (text.startsWith('#')) return true;
  const { grammar, semantics } = getGrammarAndSemantics();
  const match = matchLine(grammar, text);
  if (!match || semantics(match).isNote()) return true;
  if (!WORDS_ONLY.test(text)) return false;
  const state = new State();
  for (const name of names) state.setVariable(name, 'constant', result(0));
  try {
    semantics(match).eval(state);
  } catch (e) {
    return e.undefinedName === true;
  }
  return false;
}

export function evaluate(input) {
  const { grammar, semantics } = getGrammarAndSemantics();
  const state = new State();
  const results = [];

  for (const [i, rawLine] of input.split('\n').entries()) {
    const line = stripComment(rawLine.trim());
    state.startLine(i);

    if (startsSection(line)) state.takeEntries();

    if (line === '' || startsSection(line)) {
      results.push(null);
      continue;
    }

    try {
      const match = matchLine(grammar, line);
      const res = match ? semantics(match).eval(state) : null;
      if (res && res.value !== undefined) {
        state.previousResult = res;
        state.notePlain(res);
        results.push({ ...res, uses: [...state.uses].sort((a, b) => a - b) });
      } else {
        results.push(null);
      }
    } catch (e) {
      if (e.undefinedName && WORDS_ONLY.test(line)) {
        results.push(null);
        continue;
      }
      results.push({ error: e instanceof NoResult ? e.message : DEFAULT_ERROR });
    }
  }

  return results;
}
