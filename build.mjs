#!/usr/bin/env node
/* ============================================================================
   build.mjs — assemble the self-contained, offline Executive Deck Generator.

   Single source of truth lives in:
     vendor/  … pinned third-party libraries (verbatim, minified)
     src/     … the application (kpi.js, rollup.js, app.js) + HTML shell
     data/    … sample CSV exports, inlined so the app works with no server

   Output:
     index.html … one file, no build step to run it, nothing leaves the machine.

   Run:  node build.mjs      (or: npm run build)
============================================================================ */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// Load order matters: vendor libs first, then engine, sample data, controller.
// Each file carries its own identifying comment header, so wrap it verbatim.
// Charts are hand-rolled SVG (kpi-charts.js) and PNG export is self-contained,
// so Chart.js / PptxGenJS / html-to-image are no longer bundled.
const FILES = [
  'vendor/papaparse.min.js',
  'vendor/xlsx.full.min.js',
  'src/kpi.js',
  'src/kpi-charts.js',
];

const script = (body) => `<script>\n${body.trim()}\n</script>`;

// Inline the sample CSVs as window.SAMPLE so "Load sample data" works offline.
const sampleCases   = read('data/sample_cases.csv');
const sampleSurveys = read('data/sample_surveys.csv');
const sampleBlock = script(
  `/* sample data — inlined from data/*.csv by build.mjs */\n` +
  `window.SAMPLE = ${JSON.stringify({ cases: sampleCases, surveys: sampleSurveys })};`);

const parts = [
  ...FILES.map((path) => script(read(path))),
  sampleBlock,
  script(read('src/app.js')),
];

const template = read('src/index.template.html');
if (!template.includes('<!--BUILD:SCRIPTS-->')) {
  console.error('src/index.template.html is missing the <!--BUILD:SCRIPTS--> marker.');
  process.exit(1);
}
// Use a replacer *function* so `$` sequences in the vendored libs (e.g. `$&`,
// `$'` inside SheetJS/PptxGenJS) are inserted literally, not as replace patterns.
const bundle = parts.join('\n');
const html = template.replace('<!--BUILD:SCRIPTS-->', () => bundle);

writeFileSync(join(ROOT, 'index.html'), html);
const kb = (n) => (n / 1024).toFixed(0).padStart(5) + ' KB';
console.log('Built index.html');
console.log(kb(html.length), 'total');
console.log(kb(sampleBlock.length), 'inlined sample data');
