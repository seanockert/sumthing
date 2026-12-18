// Runs the regression cases. Usage: node test/run.js
import { runGroup, evaluate, isNoteLine } from './harness.js';
import { CASES, SHAPE_CASES, META_CASES, NOTE_CASES } from './cases.js';

let passed = 0;
const failures = [];

for (const [group, cases] of CASES) {
  const got = runGroup(cases.map(c => c[0]));
  cases.forEach(([input, expected], i) => {
    if (got[i] === expected) passed++;
    else failures.push({ group, input, expected, got: got[i] });
  });
}

for (const [group, lines, shape] of SHAPE_CASES) {
  const got = runGroup(lines);
  lines.forEach((input, i) => {
    if (shape.test(got[i])) passed++;
    else failures.push({ group, input, expected: String(shape), got: got[i] });
  });
}

for (const [group, lines, check] of META_CASES) {
  if (check(evaluate(lines.join('\n')))) passed++;
  else failures.push({ group, input: lines.join(' | '), expected: 'check to hold', got: 'it did not' });
}

for (const [line, expected, names] of NOTE_CASES) {
  const got = isNoteLine(line, names);
  if (got === expected) passed++;
  else failures.push({ group: 'isNoteLine', input: line, expected, got });
}

for (const f of failures) {
  console.log(`FAIL  ${f.group}: ${JSON.stringify(f.input)}`);
  console.log(`      expected ${JSON.stringify(f.expected)}`);
  console.log(`      got      ${JSON.stringify(f.got)}`);
}

console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
