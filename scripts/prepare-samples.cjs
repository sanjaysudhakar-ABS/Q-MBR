#!/usr/bin/env node
/* Downsample full data/*.csv into data/bundle/* for a lean offline index.html. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function parseCSV(text) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.length);
  const headers = splitLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const o = {};
    headers.forEach((h, i) => { o[h] = vals[i] ?? ''; });
    return o;
  });
  return { headers, rows };
}
function splitLine(line) {
  const vals = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { q = !q; continue; }
    if (c === ',' && !q) { vals.push(cur); cur = ''; continue; }
    cur += c;
  }
  vals.push(cur);
  return vals.map((v) => v.trim());
}
function toCSV(headers, rows) {
  return headers.join(',') + '\n' + rows.map((r) => headers.map((h) => {
    const v = String(r[h] ?? '');
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(',')).join('\n') + '\n';
}
function downsample(rows, target) {
  if (rows.length <= target) return rows;
  const step = rows.length / target;
  const out = [];
  for (let i = 0; i < target; i++) out.push(rows[Math.floor(i * step)]);
  return out;
}

const outDir = path.join(ROOT, 'data', 'bundle');
fs.mkdirSync(outDir, { recursive: true });

for (const [name, target] of [['sample_cases.csv', 2500], ['sample_surveys.csv', 1500]]) {
  const src = path.join(ROOT, 'data', name);
  const { headers, rows } = parseCSV(fs.readFileSync(src, 'utf8'));
  const slim = downsample(rows, target);
  const dest = path.join(outDir, name);
  fs.writeFileSync(dest, toCSV(headers, slim));
  console.log(name, rows.length, '→', slim.length, `(${(fs.statSync(dest).size / 1024).toFixed(0)} KB)`);
}
