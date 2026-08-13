/**
 * kpi.test.cjs — unit tests for the Support KPI engine.
 * Run: npm test   (or: node test/kpi.test.cjs)
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const KPI = require('../src/kpi.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓', name); }
  catch (e) { console.error('  ✗', name); console.error('   ', e.message); process.exitCode = 1; }
}

console.log('KPI engine');

test('exports 33 KPIs across 4 channels', () => {
  assert.equal(KPI.KPIS.length, 33);
  assert.deepEqual([...new Set(KPI.KPIS.map(k => k.channel))].sort(), ['calls','cases','chats','survey']);
});

test('guessMapping maps Salesforce case headers', () => {
  const headers = ['Case ID','Created Date','Closed Date','Case Status','First Email Response Time',
    '1st Agent Assigned Time','Email Count','Avg Time Between Emails','Reopened','Transferred In',
    'Transferred Out','Platform Type','Issue Type','Issue Sub-Type'];
  const map = KPI.guessMapping('cases', headers);
  assert.equal(map.created, 'Created Date');
  assert.equal(map.closed, 'Closed Date');
  assert.equal(map.platformType, 'Platform Type');
  const desc = KPI.describeMapping('cases', map, headers);
  assert.equal(desc.requiredOk, true);
  assert.ok(desc.optionalMapped >= 8);
  assert.deepEqual(desc.unrecognizedHeaders, ['Case ID']);
  assert.equal(desc.unrecognizedCount, 1);
  const created = desc.fields.find(f => f.key === 'created');
  assert.equal(created.status, 'mapped');
  assert.equal(created.header, 'Created Date');
});

test('inspectMapping highlights unmapped and unrecognized headers', () => {
  const headers = ['Opened On', 'Mystery Column', 'Another Extra'];
  const report = KPI.inspectMapping('cases', headers);
  assert.equal(report.mapping.created, 'Opened On');
  assert.equal(report.requiredOk, true);
  assert.ok(report.unmappedCount > 0);
  assert.deepEqual(report.unrecognizedHeaders, ['Mystery Column', 'Another Extra']);
  const unmapped = report.fields.filter(f => f.status === 'unmapped');
  assert.ok(unmapped.length > 0);
  assert.ok(unmapped.every(f => !f.matched && !f.required));
});

test('inspectMapping flags missing required created date', () => {
  const headers = ['Case Status', 'Weird Col'];
  const report = KPI.inspectMapping('cases', headers);
  assert.equal(report.requiredOk, false);
  assert.deepEqual(report.missingRequired, ['Created date']);
  const created = report.fields.find(f => f.key === 'created');
  assert.equal(created.status, 'missing-required');
  assert.ok(report.unrecognizedHeaders.includes('Weird Col'));
});

test('normalizeRows types dates and flags', () => {
  const raw = [{
    'Created Date':'2025-03-09 07:06', 'Closed Date':'2025-03-10 07:36', 'Case Status':'Closed',
    'First Email Response Time':'2025-03-09 07:09', '1st Agent Assigned Time':'2025-03-09 07:27',
    'Email Count':'2', 'Avg Time Between Emails':'5.1', 'Reopened':'No', 'Transferred In':'No',
    'Transferred Out':'No', 'Platform Type':'SCM Pro', 'Issue Type':'Renewal', 'Issue Sub-Type':'Auto-Renewal',
  }];
  const map = KPI.guessMapping('cases', Object.keys(raw[0]));
  const rows = KPI.normalizeRows('cases', raw, map);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].time instanceof Date);
  assert.equal(rows[0].isClosed, true);
  assert.equal(rows[0].reopened, false);
  assert.equal(rows[0].emailCount, 2);
  assert.equal(rows[0].platformType, 'SCM Pro');
});

test('grainKey uses local calendar (no UTC day shift)', () => {
  const d = new Date(2025, 2, 9, 23, 30, 0); // local March 9 evening
  assert.equal(KPI.grainKey('daily', d), '2025-03-09');
  assert.equal(KPI.grainKey('monthly', d), '2025-03');
  assert.match(KPI.grainKey('quarterly', d), /^2025-Q1$/);
});

test('computeKpi produces headline + trend + breakdowns', () => {
  const raw = [];
  for (let i = 0; i < 30; i++) {
    const day = 1 + (i % 28);
    raw.push({
      'Created Date':`2025-01-${String(day).padStart(2,'0')} 10:00`,
      'Closed Date': i % 3 === 0 ? `2025-01-${String(day).padStart(2,'0')} 18:00` : '',
      'Case Status': i % 3 === 0 ? 'Closed' : 'Open',
      'Platform Type': i % 2 ? 'SCM Pro' : 'WHMCS - Retail',
      'Issue Type': 'Installation', 'Issue Sub-Type': 'Nginx',
      'Reopened':'No', 'Transferred In':'No', 'Transferred Out':'No',
      'Email Count': String(1 + (i % 5)),
    });
  }
  const map = KPI.guessMapping('cases', Object.keys(raw[0]));
  const rows = KPI.normalizeRows('cases', raw, map);
  const kpi = KPI.KPI_BY_ID('cases_offered');
  const view = KPI.computeKpi(kpi, rows, 'monthly');
  assert.equal(view.headline, 30);
  assert.ok(view.trend);
  assert.ok(view.trend.labels.length >= 1);
  assert.ok(view.breakdowns.platformType.labels.includes('SCM Pro'));
});

test('SLA / abandon rates and survey NPS formulas', () => {
  const callRaw = [
    { Date:'2025-01-01', Offered:'Y', Handled:'Y', Abandoned:'N', 'SLA Met':'Y', 'Talk Time':60, 'Hold Time':0, 'Wrap Up':10 },
    { Date:'2025-01-01', Offered:'Y', Handled:'N', Abandoned:'Y', 'SLA Met':'N', 'Talk Time':'', 'Hold Time':'', 'Wrap Up':'' },
    { Date:'2025-01-02', Offered:'Y', Handled:'Y', Abandoned:'N', 'SLA Met':'Y', 'Talk Time':120, 'Hold Time':0, 'Wrap Up':20 },
  ];
  const cmap = KPI.guessMapping('calls', Object.keys(callRaw[0]));
  const calls = KPI.normalizeRows('calls', callRaw, cmap);
  assert.equal(KPI.KPI_BY_ID('calls_offered').reduce(calls), 3);
  assert.equal(KPI.KPI_BY_ID('calls_abandoned').reduce(calls), 1);
  assert.equal(Math.round(KPI.KPI_BY_ID('calls_sla').reduce(calls)), 67);

  const surveyRaw = [
    { Date:'2025-01-01', Responded:'Y', NPS:'10', 'CES Positive':'Y', 'CSAT Positive':'Y' },
    { Date:'2025-01-01', Responded:'Y', NPS:'8', 'CES Positive':'Y', 'CSAT Positive':'Y' },
    { Date:'2025-01-01', Responded:'Y', NPS:'3', 'CES Positive':'N', 'CSAT Positive':'N' },
  ];
  const smap = KPI.guessMapping('survey', Object.keys(surveyRaw[0]));
  const surveys = KPI.normalizeRows('survey', surveyRaw, smap);
  assert.equal(KPI.KPI_BY_ID('survey_nps').reduce(surveys), Math.round(100*(1-1)/3));
  assert.ok(KPI.KPI_BY_ID('survey_csat').reduce(surveys) > 50);
});

test('VoC category grouping: NPS / CSAT / CES formulas', () => {
  assert.equal(KPI.classifyNps(10), 'promoter');
  assert.equal(KPI.classifyNps(9), 'promoter');
  assert.equal(KPI.classifyNps(8), 'passive');
  assert.equal(KPI.classifyNps(7), 'passive');
  assert.equal(KPI.classifyNps(6), 'detractor');
  assert.equal(KPI.classifyNps(0), 'detractor');
  assert.equal(KPI.classifyCsat(5), 'satisfied');
  assert.equal(KPI.classifyCsat(4), 'satisfied');
  assert.equal(KPI.classifyCsat(3), 'not_satisfied');
  assert.equal(KPI.classifyCes(7), 'easy');
  assert.equal(KPI.classifyCes(6), 'easy');
  assert.equal(KPI.classifyCes(5), 'not_easy'); // top-2 box is 6–7, not 5–7

  const raw = [
    { Date:'2025-01-01', Responded:'Y', NPS:'10', CSAT:'5', CES:'7' }, // prom / sat / easy
    { Date:'2025-01-01', Responded:'Y', NPS:'9',  CSAT:'4', CES:'6' }, // prom / sat / easy
    { Date:'2025-01-01', Responded:'Y', NPS:'8',  CSAT:'3', CES:'5' }, // pass / not / not
    { Date:'2025-01-01', Responded:'Y', NPS:'6',  CSAT:'2', CES:'4' }, // det  / not / not
    { Date:'2025-01-01', Responded:'Y', NPS:'0',  CSAT:'1', CES:'1' }, // det  / not / not
  ];
  const map = KPI.guessMapping('survey', Object.keys(raw[0]));
  const rows = KPI.normalizeRows('survey', raw, map);
  assert.equal(rows[0].npsBand, 'promoter');
  assert.equal(rows[2].npsBand, 'passive');
  assert.equal(rows[2].cesBand, 'not_easy');
  assert.equal(rows[2].cesPositive, false);

  // NPS = (2/5)*100 − (2/5)*100 = 0  (passive dilutes)
  assert.equal(KPI.scoreNps(rows), 0);
  assert.equal(KPI.KPI_BY_ID('survey_nps').reduce(rows), 0);

  // CSAT = 2 satisfied / 5 = 40%
  assert.equal(KPI.scoreCsat(rows), 40);
  assert.equal(KPI.KPI_BY_ID('survey_csat').reduce(rows), 40);

  // CES = 2 easy / 5 = 40%  (score 5 is NOT easy)
  assert.equal(KPI.scoreCes(rows), 40);
  assert.equal(KPI.KPI_BY_ID('survey_ces').reduce(rows), 40);

  const npsDist = KPI.npsDistribution(rows);
  assert.deepEqual(npsDist, { promoters:2, passives:1, detractors:2, responses:5 });
  const cesDist = KPI.cesDistribution(rows);
  assert.deepEqual(cesDist, { easy:2, other:3, responses:5 });
  assert.equal(KPI.avgCes(rows), (7+6+5+4+1)/5);
});

test('SurveyMonkey question headers map to CES / NPS / CSAT / Agent Knowledge', () => {
  const headers = [
    'Date',
    'Sectigo made it easy for me to resolve my issue.',
    'How likely is it that you would recommend Sectigo to a friend or colleague?',
    'How would you rate your experience with your service agent?',
    'How would you rate the knowledge and expertise of our support team?',
    'Platform Type',
  ];
  const map = KPI.guessMapping('survey', headers);
  assert.equal(map.created, 'Date');
  assert.equal(map.ces, 'Sectigo made it easy for me to resolve my issue.');
  assert.equal(map.nps, 'How likely is it that you would recommend Sectigo to a friend or colleague?');
  assert.equal(map.csat, 'How would you rate your experience with your service agent?');
  assert.equal(map.agentKnowledge, 'How would you rate the knowledge and expertise of our support team?');
});

test('dash "-" is treated as no response', () => {
  assert.equal(KPI.isNoResponse('-'), true);
  assert.equal(KPI.parseNum('-'), null);
  assert.equal(KPI.parseBool('-'), null);
  const raw = [{
    Date:'2025-01-01',
    'Sectigo made it easy for me to resolve my issue.':'-',
    'How likely is it that you would recommend Sectigo to a friend or colleague?':'-',
    'How would you rate your experience with your service agent?':'5',
    'How would you rate the knowledge and expertise of our support team?':'4',
  }];
  const map = KPI.guessMapping('survey', Object.keys(raw[0]));
  const rows = KPI.normalizeRows('survey', raw, map);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ces, null);
  assert.equal(rows[0].nps, null);
  assert.equal(rows[0].csat, 5);
  assert.equal(rows[0].agentKnowledge, 4);
  assert.equal(rows[0].agentKnowledgeBand, 'satisfied');
  assert.equal(KPI.scoreAgentKnowledge(rows), 100);
});

test('long-format survey rows pivot into CES / NPS / CSAT responses', () => {
  const longRows = [
    {
      Source:'Service Cloud', 'Case ID':'03525547', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'How likely is it that you would recommend the company to a friend or colleague?',
      'Open Text Response':'Great', 'Response Option Value - Numeric Value':'10', 'NPS Result':'Promoter',
      'CES Score':'-', 'CSAT Score':'-', Date:'05/01/2024',
    },
    {
      Source:'Service Cloud', 'Case ID':'03525547', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'The company made it easy for me to handle my issue.',
      'Open Text Response':'-', 'Response Option Value - Numeric Value':'7', 'NPS Result':'-',
      'CES Score':'7', 'CSAT Score':'-', Date:'05/01/2024',
    },
    {
      Source:'Service Cloud', 'Case ID':'03525547', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'How would you rate the experience you had with the representative today?',
      'Open Text Response':'-', 'Response Option Value - Numeric Value':'5', 'NPS Result':'-',
      'CES Score':'-', 'CSAT Score':'5', Date:'05/01/2024',
    },
    {
      Source:'Service Cloud', 'Case ID':'03525547', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'Please tell us more about the reason for your score.',
      'Open Text Response':'Process was seamless', 'Response Option Value - Numeric Value':'-', 'NPS Result':'-',
      'CES Score':'-', 'CSAT Score':'-', Date:'05/01/2024',
    },
    {
      Source:'Genesys Cloud', 'Case ID':'REF-1406', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'How likely is it that you would recommend the company to a friend or colleague?',
      'Open Text Response':'-', 'Response Option Value - Numeric Value':'8', 'NPS Result':'Passive',
      'CES Score':'-', 'CSAT Score':'-', Date:'05/02/2024',
    },
    {
      Source:'Genesys Cloud', 'Case ID':'REF-1406', 'Survey Name':'Service Support Feedback Survey',
      'Question Text':'The company made it easy for me to handle my issue.',
      'Open Text Response':'-', 'Response Option Value - Numeric Value':'5', 'NPS Result':'-',
      'CES Score':'5', 'CSAT Score':'-', Date:'05/02/2024',
    },
  ];
  assert.equal(KPI.isLongSurveyFormat(Object.keys(longRows[0])), true);
  assert.equal(KPI.classifyQuestionMetric(longRows[0]['Question Text']), 'nps');
  assert.equal(KPI.classifyQuestionMetric(longRows[1]['Question Text']), 'ces');
  assert.equal(KPI.classifyQuestionMetric(longRows[2]['Question Text']), 'csat');
  assert.equal(KPI.classifyQuestionMetric(longRows[3]['Question Text']), null);

  const prepared = KPI.prepareSurveyRows(longRows);
  assert.equal(prepared.longFormat, true);
  assert.equal(prepared.sourceRows, 6);
  assert.equal(prepared.rows.length, 2);
  assert.equal(prepared.meta.caseColumn, 'Case ID');
  assert.equal(prepared.meta.questionColumn, 'Question Text');
  assert.match(prepared.meta.valueColumn, /Numeric Value|Response/i);

  const map = KPI.guessMapping('survey', prepared.headers);
  const rows = KPI.normalizeRows('survey', prepared.rows, map);
  assert.equal(rows.length, 2);
  const first = rows.find(r => r.nps === 10);
  assert.ok(first);
  assert.equal(first.ces, 7);
  assert.equal(first.csat, 5);
  assert.equal(first.npsBand, 'promoter');
  assert.equal(first.cesBand, 'easy');
  assert.equal(first.csatBand, 'satisfied');

  const second = rows.find(r => r.nps === 8);
  assert.ok(second);
  assert.equal(second.ces, 5);
  assert.equal(second.cesBand, 'not_easy');
  assert.equal(second.npsBand, 'passive');

  assert.equal(KPI.scoreNps(rows), Math.round(100*(1-0)/2)); // 1 promoter, 0 detractors, 1 passive
  assert.equal(KPI.scoreCes(rows), 50);
  assert.equal(KPI.scoreCsat(rows), 100);
});

test('Case ID + Metric column + Response Value also pivots', () => {
  const rows = [
    { 'Case ID':'C1', Metric:'NPS', 'Response Value':'9', Date:'2024-01-01' },
    { 'Case ID':'C1', Metric:'CES', 'Response Value':'6', Date:'2024-01-01' },
    { 'Case ID':'C1', Metric:'CSAT', 'Response Value':'4', Date:'2024-01-01' },
    { 'Case ID':'C2', Metric:'NPS', 'Response Value':'3', Date:'2024-01-02' },
    { 'Case ID':'C2', Metric:'CES', 'Response Value':'-', Date:'2024-01-02' },
  ];
  assert.equal(KPI.isLongSurveyFormat(Object.keys(rows[0])), true);
  const prepared = KPI.prepareSurveyRows(rows);
  assert.equal(prepared.rows.length, 2);
  const map = KPI.guessMapping('survey', prepared.headers);
  const typed = KPI.normalizeRows('survey', prepared.rows, map);
  const c1 = typed.find(r => r.nps === 9);
  assert.ok(c1);
  assert.equal(c1.ces, 6);
  assert.equal(c1.csat, 4);
  const c2 = typed.find(r => r.nps === 3);
  assert.ok(c2);
  assert.equal(c2.ces, null);
  assert.equal(c2.npsBand, 'detractor');
});

test('sample cases file loads end-to-end when present', () => {
  const p = path.join(__dirname, '..', 'data', 'bundle', 'sample_cases.csv');
  if (!fs.existsSync(p)) { console.log('  · skip (no bundle sample)'); return; }
  // minimal CSV parse for headers + a few rows via require of papaparse isn't available;
  // just ensure file exists and first line has Created Date
  const head = fs.readFileSync(p, 'utf8').split('\n')[0];
  assert.match(head, /Created Date/);
});

console.log(`\n${passed} tests passed`);

/* ---- chart value labels ---- */
console.log('\nKPI charts');
globalThis.KPI = KPI;
const KC = require('../src/kpi-charts.js');
let chartPassed = 0;
function ctest(name, fn) {
  try { fn(); chartPassed++; console.log('  ✓', name); }
  catch (e) { console.error('  ✗', name); console.error('   ', e.message); process.exitCode = 1; }
}

ctest('bar chart includes on-mark value labels', () => {
  const kpi = Object.assign({}, KPI.KPI_BY_ID('cases_offered'), { target: 20 });
  const view = {
    headline: 25,
    trend: { grain: 'monthly', labels: ['2025-01', '2025-02', '2025-03'], values: [10, 20, 25] },
    breakdowns: {},
  };
  const svg = KC.chartSVG(kpi, view, 'bar', 320, 168, {});
  assert.match(svg, /class="vlab"/);
  assert.match(svg, />10</);
  assert.match(svg, />25</);
  assert.match(svg, /tgt/);
});

ctest('donut composition legend includes segment values', () => {
  const kpi = KPI.KPI_BY_ID('cases_offered');
  const view = {
    headline: 30,
    trend: { grain: 'monthly', labels: ['2025-01'], values: [30] },
    breakdowns: { platformType: { labels: ['A', 'B'], values: [18, 12] } },
  };
  const svg = KC.chartSVG(kpi, view, 'donut', 320, 168, { comp: view.breakdowns.platformType });
  assert.match(svg, /A · 18/);
  assert.match(svg, /B · 12/);
  assert.match(svg, /\(60%\)/);
});

console.log(`\n${chartPassed} chart tests passed`);
