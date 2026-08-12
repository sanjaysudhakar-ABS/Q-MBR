#!/usr/bin/env node
/* ============================================================================
   build.mjs — assemble the self-contained, offline Support KPI Board.

   Single source of truth lives in:
     vendor/  … pinned third-party libraries (PapaParse, SheetJS)
     src/     … kpi.js, kpi-charts.js, app.js + HTML shell
     data/bundle/ … slim sample CSVs inlined for offline "Load sample"

   Full sample exports remain in data/*.csv for local testing.

   Output:
     index.html … one file, no build step to run it, nothing leaves the machine.

   Run:  node build.mjs      (or: npm run build)
============================================================================ */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// Load order: vendor libs → engine → charts → sample → controller.
// Charts are hand-rolled SVG; PNG export is self-contained.
const FILES = [
  'vendor/papaparse.min.js',
  'vendor/xlsx.full.min.js',
  'src/kpi.js',
  'src/kpi-charts.js',
];

const script = (body) => `<script>\n${body.trim()}\n</script>`;

const casesPath = existsSync(join(ROOT, 'data/bundle/sample_cases.csv'))
  ? 'data/bundle/sample_cases.csv' : 'data/sample_cases.csv';
const surveysPath = existsSync(join(ROOT, 'data/bundle/sample_surveys.csv'))
  ? 'data/bundle/sample_surveys.csv' : 'data/sample_surveys.csv';

const sampleCases   = read(casesPath);
const sampleSurveys = read(surveysPath);
const sampleBlock = script(
  `/* sample data — inlined from ${casesPath} + ${surveysPath} by build.mjs */\n` +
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
// Replacer *function* so `$` sequences in vendored libs insert literally.
const bundle = parts.join('\n');
const html = template.replace('<!--BUILD:SCRIPTS-->', () => bundle);

writeFileSync(join(ROOT, 'index.html'), html);
const kb = (n) => (n / 1024).toFixed(0).padStart(5) + ' KB';
console.log('Built index.html');
console.log(kb(html.length), 'total');
console.log(kb(sampleBlock.length), 'inlined sample data');
console.log('  samples from', casesPath, '+', surveysPath);
