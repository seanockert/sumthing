import { UNIT_GROUPS, TEMP_CONVERSIONS, UNIT_SPELLINGS, normalizeUnit } from './tables.js';
import { CURRENCY_CODES, getDefaultCurrencyCode } from './currency.js';

const SHORT_SPELLING = {};
for (const spelling of UNIT_SPELLINGS) {
  if (spelling.includes(' ')) continue;
  const canonical = normalizeUnit(spelling);
  const best = SHORT_SPELLING[canonical];
  // Single letters ("t", "b") read badly in a menu
  const score = s => (s.length < 2 ? 99 : s.length);
  if (!best || score(spelling) < score(best)) SHORT_SPELLING[canonical] = spelling;
}

export function conversionTargets(res) {
  if (!res || res.value === undefined) return [];
  if (res.currencyCode) {
    const home = getDefaultCurrencyCode();
    const codes = [home, ...[...CURRENCY_CODES].filter(c => c !== home)];
    return codes.filter(c => c !== res.currencyCode).map(c => c.toUpperCase());
  }
  const group = res.unitGroup;
  const units = group === 'temperature' ? Object.keys(TEMP_CONVERSIONS) : Object.keys(UNIT_GROUPS[group] || {});
  return units.filter(u => u !== res.unit).map(u => SHORT_SPELLING[u] || u);
}

export function stripConversion(line) {
  return line.replace(/\s+(in|to|into|as)\s+[^\s].*$/i, '');
}
