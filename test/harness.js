// Shared setup for the test scripts.
//
// The app runs in a browser: ohm arrives from a script tag, and currency uses
// localStorage plus a rates fetch. Node has neither, so pin both here. The
// currency and the rates are fixed so a result never depends on the machine
// that runs the tests.
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

// Rates relative to USD. Round numbers, so an expected value stays readable.
// THB has no rate, so the tests can show what happens when a rate is missing.
const TEST_RATES = {
  usd: 1, eur: 0.5, gbp: 0.4, aud: 2, cad: 1.25, nzd: 2.5, jpy: 100, chf: 0.8,
  cny: 8, inr: 80, sgd: 1.6, hkd: 8, krw: 1000, sek: 10, nok: 10, dkk: 5,
  brl: 5, zar: 20, mxn: 20,
  idr: 16000, myr: 4, php: 50, vnd: 25000, twd: 30, pln: 4, czk: 20, huf: 400, ils: 4,
  aed: 4, sar: 4, ars: 1000, clp: 900, egp: 50, ngn: 1500, kes: 130, pkr: 280, bdt: 120,
  isk: 140, ron: 5,
};

const store = new Map([
  ['sumthing_currency', 'usd'],
  ['sumthing_rates', JSON.stringify({ at: Date.now(), rates: TEST_RATES })],
]);

globalThis.localStorage = {
  getItem: key => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: key => store.delete(key),
};

vm.runInThisContext(fs.readFileSync(path.join(scriptsDir, 'ohm.min.js'), 'utf8'));

const { evaluate, isNoteLine } = await import(path.join(scriptsDir, 'evaluator.js'));
const { formatResult } = await import(path.join(scriptsDir, 'formatter.js'));
const { fetchRates } = await import(path.join(scriptsDir, 'currency.js'));

// Reads the pinned rates from the shim above and returns before any network use
await fetchRates();

// Evaluates one group as a single document, so variables and sums carry across
// its lines the way they do in a sheet.
export { evaluate, isNoteLine };

export function runGroup(lines) {
  const results = evaluate(lines.join('\n'));
  return results.map(res => (res ? formatResult(res) : ''));
}
