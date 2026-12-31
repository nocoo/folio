import fs from 'node:fs/promises';
import path from 'node:path';

const lcovPath = process.argv[2] || path.resolve('coverage/lcov.info');
const minLines = Number(process.env.MIN_LINES || 90);
const minFunctions = Number(process.env.MIN_FUNCTIONS || 90);

const content = await fs.readFile(lcovPath, 'utf8');
let lf = 0;
let lh = 0;
let fnf = 0;
let fnh = 0;

for (const line of content.split('\n')) {
  if (line.startsWith('LF:')) lf += Number(line.slice(3));
  else if (line.startsWith('LH:')) lh += Number(line.slice(3));
  else if (line.startsWith('FNF:')) fnf += Number(line.slice(4));
  else if (line.startsWith('FNH:')) fnh += Number(line.slice(4));
}

const linePct = lf ? (lh / lf) * 100 : 0;
const funcPct = fnf ? (fnh / fnf) * 100 : 0;
const summary = `LCOV coverage: lines ${linePct.toFixed(2)}% (${lh}/${lf}), functions ${funcPct.toFixed(2)}% (${fnh}/${fnf})`;

if (lf === 0 || fnf === 0 || linePct < minLines || funcPct < minFunctions) {
  console.error(
    `${summary} — below threshold (${minLines}% lines / ${minFunctions}% functions)`,
  );
  process.exit(1);
}
console.log(`${summary} — OK`);
