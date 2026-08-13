/* ============================================================================
   kpi.js — Support Ops KPI engine, aligned to the Sectigo Reporting BRD v1.1
   Framework-free. Works in the browser (window.KPI) and Node (module.exports).

   Channels:  calls · chats · cases · survey
   Grains:    daily · weekly · monthly · quarterly · annual  (user-selectable)
   Breakdown: Platform Type · Issue Type · Issue Sub-Type  (BRD §5.5)

   Each KPI is one reduce(rows) function. Trend (at any grain) and every
   breakdown are "partition the rows, apply the same reduce" — so adding a KPI
   is a few lines and it automatically gets a headline, a trend at all five
   grains, and all three drill-downs.
============================================================================ */
(function (root) {
'use strict';

const CHANNELS = ['calls', 'chats', 'cases', 'survey'];
const CHANNEL_LABEL = { calls:'Calls', chats:'Chats', cases:'Cases', survey:'Survey' };

/* time grains ------------------------------------------------------------- */
const GRAINS = [
  {key:'daily',     label:'Daily'},
  {key:'weekly',    label:'Weekly'},
  {key:'monthly',   label:'Monthly'},
  {key:'quarterly', label:'Quarterly'},
  {key:'annual',    label:'Annual'},
];

/* breakdown dimensions (BRD §5.5) ---------------------------------------- */
const DRILL_DIMS = [
  {key:'platformType', label:'Platform Type'},
  {key:'issueType',    label:'Issue Type'},
  {key:'issueSubType', label:'Issue Sub-Type'},
];

/* ------------------------------------------------------------------------ */
/* Column field definitions per channel. `synonyms` drive auto-mapping.     */
/* Shared classification fields (platform/issue/subtype) appear on each.    */
/* ------------------------------------------------------------------------ */
const CLASS_FIELDS = [
  {key:'platformType', label:'Platform Type', required:false,
    synonyms:['platform type','platform','product platform','product']},
  {key:'issueType', label:'Issue Type', required:false,
    synonyms:['issue type','case type','case reason','category','type','issue']},
  {key:'issueSubType', label:'Issue Sub-Type', required:false,
    synonyms:['issue sub-type','issue subtype','sub type','subtype','sub-type','sub category','subcategory']},
];

const FIELD_DEFS = {
  calls: [
    {key:'created', label:'Call date / time', required:true,
      synonyms:['date','call date','start time','started','created','call time','timestamp','offered time']},
    {key:'offered', label:'Offered (Y/N or count flag)', required:false,
      synonyms:['offered','call offered','entered queue','is offered']},
    {key:'handled', label:'Handled (Y/N)', required:false,
      synonyms:['handled','answered','call handled','is handled','was answered']},
    {key:'abandoned', label:'Abandoned (Y/N)', required:false,
      synonyms:['abandoned','abandon','call abandoned','dropped','missed']},
    {key:'warmTransfer', label:'Warm transfer (Y/N or count)', required:false,
      synonyms:['warm transfer','warm transfers','warm transfer count']},
    {key:'directTransfer', label:'Direct transfer (Y/N or count)', required:false,
      synonyms:['direct transfer','direct transfers','direct transfer count']},
    {key:'sla', label:'Answered within SLA (Y/N)', required:false,
      synonyms:['sla met','answered within sla','within sla','sla','service level','answered in sla']},
    {key:'talk', label:'Talk time (sec)', required:false,
      synonyms:['talk time','talk','talk seconds','talk time (s)']},
    {key:'hold', label:'Hold time (sec)', required:false,
      synonyms:['hold time','hold','hold seconds','hold time (s)']},
    {key:'wrap', label:'Wrap-up time (sec)', required:false,
      synonyms:['wrap up','wrap-up','wrap','wrap time','after call work','acw','wrap time (s)']},
    {key:'handleTime', label:'Handle time (sec) — if pre-computed', required:false,
      synonyms:['handle time','aht','handle time (s)','handling time','duration','call duration']},
    ...CLASS_FIELDS,
  ],
  chats: [
    {key:'created', label:'Chat date / time', required:true,
      synonyms:['date','chat date','start time','started','created','timestamp','offered time']},
    {key:'offered', label:'Offered (Y/N)', required:false,
      synonyms:['offered','chat offered','entered queue','is offered']},
    {key:'handled', label:'Handled (Y/N)', required:false,
      synonyms:['handled','answered','chat handled','is handled']},
    {key:'overflowed', label:'Overflowed / abandoned (Y/N)', required:false,
      synonyms:['overflowed','overflow','abandoned','abandon','dropped','missed']},
    {key:'warmTransfer', label:'Warm transfer (Y/N or count)', required:false,
      synonyms:['warm transfer','warm transfers','warm transfer count']},
    {key:'directTransfer', label:'Direct transfer (Y/N or count)', required:false,
      synonyms:['direct transfer','direct transfers','direct transfer count']},
    {key:'sla', label:'Answered within SLA (Y/N)', required:false,
      synonyms:['sla met','answered within sla','within sla','sla','service level']},
    {key:'talk', label:'Talk time (sec)', required:false,
      synonyms:['talk time','talk','talk seconds','talk time (s)']},
    {key:'hold', label:'Hold time (sec)', required:false,
      synonyms:['hold time','hold','hold seconds','hold time (s)']},
    {key:'wrap', label:'Wrap-up time (sec)', required:false,
      synonyms:['wrap up','wrap-up','wrap','wrap time','after chat work','wrap time (s)']},
    {key:'handleTime', label:'Handle time (sec) — if pre-computed', required:false,
      synonyms:['handle time','aht','handle time (s)','handling time','duration','chat duration']},
    {key:'chatMsgs', label:'Messages in chat', required:false,
      synonyms:['message count','messages','msgs','chat messages','total messages','number of messages']},
    ...CLASS_FIELDS,
  ],
  cases: [
    {key:'created', label:'Created date', required:true,
      synonyms:['created date','created','opened','opened on','open date','date opened','created on','date']},
    {key:'closed', label:'Closed date', required:false,
      synonyms:['closed date','closed','resolved','resolution date','close date','date closed','closed on']},
    {key:'status', label:'Case status', required:false,
      synonyms:['case status','status','state']},
    {key:'firstResponse', label:'First email response time', required:false,
      synonyms:['first email response time','first response time','first response','first reply','frt','first email response']},
    {key:'agentAssigned', label:'1st agent assigned time', required:false,
      synonyms:['1st agent assigned time','agent assigned time','first agent assigned','assigned time','agent assigned']},
    {key:'emailCount', label:'Emails on case', required:false,
      synonyms:['email count','emails','total emails','number of emails','email messages','messages']},
    {key:'avgTimeBetween', label:'Avg time between emails (hrs) — if pre-computed', required:false,
      synonyms:['avg time between emails','time between emails','avg email gap','email gap hours']},
    {key:'reopened', label:'Reopened (Y/N)', required:false,
      synonyms:['reopened','was reopened','reopen','is reopened','reopened flag']},
    {key:'transferredIn', label:'Transferred into Tech Support (Y/N)', required:false,
      synonyms:['transferred in','transfer in','transferred into','ticket transferred in']},
    {key:'transferredOut', label:'Transferred out of Tech Support (Y/N)', required:false,
      synonyms:['transferred out','transfer out','transferred out of','ticket transferred out']},
    {key:'sla', label:'SLA met (Y/N) — optional', required:false,
      synonyms:['sla met','within sla','sla','service level']},
    ...CLASS_FIELDS,
  ],
  survey: [
    {key:'created', label:'Survey / response date', required:true,
      synonyms:['date','sent date','response date','survey date','created','submitted','timestamp','responded date']},
    {key:'responded', label:'Responded (Y/N)', required:false,
      synonyms:['responded','did respond','completed survey','survey completed']},
    /* Raw score columns first so full question-text headers map here (not to Y/N flags). */
    {key:'ces', label:'CES raw score (1–7) — easy = 6–7', required:false,
      synonyms:[
        'ces','ces score','effort score','customer effort','ces (1-7)','ces (1-5)',
        'sectigo made it easy for me to resolve my issue',
        'the company made it easy for me to handle my issue',
        'made it easy for me to resolve my issue',
        'made it easy for me to handle my issue',
        'made it easy for me to resolve',
        'made it easy for me to handle',
        'made it easy',
        'resolve my issue',
        'handle my issue',
      ]},
    {key:'nps', label:'NPS score (0–10) — promoters 9–10, passives 7–8, detractors 0–6', required:false,
      synonyms:[
        'nps','nps score','net promoter','recommend score','nps (0-10)',
        'how likely is it that you would recommend sectigo to a friend or colleague',
        'how likely is it that you would recommend the company to a friend or colleague',
        'recommend sectigo to a friend or colleague',
        'recommend the company to a friend or colleague',
        'recommend sectigo',
        'recommend the company',
        'recommend to a friend or colleague',
        'friend or colleague',
      ]},
    {key:'csat', label:'CSAT raw score (1–5) — satisfied = 4–5', required:false,
      synonyms:[
        'csat','csat score','satisfaction','sat score','csat (1-5)',
        'how would you rate your experience with your service agent',
        'how would you rate the experience you had with the representative today',
        'experience with your service agent',
        'experience you had with the representative',
        'rate your experience with your service agent',
        'rate the experience you had with the representative',
        'service agent',
        'representative today',
      ]},
    {key:'agentKnowledge', label:'Agent knowledge score (1–5) — positive = 4–5', required:false,
      synonyms:[
        'agent knowledge','knowledge score','agent expertise','support knowledge',
        'how would you rate the knowledge and expertise of our support team',
        'knowledge and expertise of our support team',
        'knowledge and expertise',
        'expertise of our support team',
      ]},
    {key:'cesPositive', label:'CES positive (Y/N) — pre-classified easy', required:false,
      synonyms:['ces positive','effort positive','ces agree']},
    {key:'csatPositive', label:'CSAT positive (Y/N) — pre-classified satisfied', required:false,
      synonyms:['csat positive','positive survey','csat agree']},
    ...CLASS_FIELDS,
  ],
};

/* ---------- parsing helpers ---------- */
function isNoResponse(v){
  if (v === '' || v == null) return true;
  const s = String(v).trim();
  if (!s) return true;
  const low = s.toLowerCase();
  // SurveyMonkey / Sectigo exports use "-" for no response from the customer.
  return s === '-' || low === '—' || low === '–' || low === 'n/a' || low === 'na' || low === 'null' || low === 'none';
}
function parseDateVal(v){
  if (v instanceof Date && !isNaN(v)) return v;
  if (isNoResponse(v)) return null;
  if (typeof v === 'number'){
    const d = new Date(Math.round((v-25569)*86400*1000));
    return isNaN(d) ? null : d;
  }
  const s = String(v).trim();
  let d = new Date(s);
  if (!isNaN(d)) return d;
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (m){
    let a=m[1], b=m[2], y=m[3]; if (y.length===2) y='20'+y;
    d = new Date(`${y}-${b.padStart(2,'0')}-${a.padStart(2,'0')}`); if(!isNaN(d)) return d;
    d = new Date(`${y}-${a.padStart(2,'0')}-${b.padStart(2,'0')}`); if(!isNaN(d)) return d;
  }
  return null;
}
const TRUE_WORDS  = ['y','yes','true','1','met','pass','passed','on time','within sla','responded','complete','completed','positive','agree','easy','reopened','offered','handled','answered','abandoned','overflowed'];
const FALSE_WORDS = ['n','no','false','0','miss','missed','breached','not met','fail','failed','negative','disagree'];
function parseBool(v){
  if (isNoResponse(v)) return null;
  const s = String(v).trim().toLowerCase();
  if (TRUE_WORDS.includes(s)) return true;
  if (FALSE_WORDS.includes(s)) return false;
  const n = parseFloat(s); if (!isNaN(n)) return n > 0;
  return null;
}
function parseNum(v){
  if (isNoResponse(v)) return null;
  const n = parseFloat(String(v).replace(/[, ]/g,''));
  return isNaN(n) ? null : n;
}

/* ---------- long-format survey pivot ----------
   Sheet shape: one row per question/metric for a Case ID.
   Transform: group by Case ID → read Question (and/or Metric) → take Response Value
   → build one wide response with CES / NPS / CSAT / Agent Knowledge.
============================================================================ */
const LONG_SURVEY_QUESTION_SYNONYMS = [
  'question text','question','question name','survey question','question title','questions',
];
const LONG_SURVEY_METRIC_SYNONYMS = [
  'metric','metric name','measure','kpi','score type',
];
const LONG_SURVEY_VALUE_SYNONYMS = [
  'response option value - numeric value','response option value numeric value',
  'response option value','numeric value','response value','answer value','option value',
  'response','score value','rating','answer',
];
const LONG_SURVEY_CASE_SYNONYMS = [
  'case id','case number','caseid','case #','case no','case no.',
  'response id','survey response id','surveyed record id','number',
];
const LONG_SURVEY_DATE_SYNONYMS = [
  'date','response date','survey date','submitted','created','completed date','timestamp',
];
const QUESTION_METRIC_RULES = [
  { key:'nps', patterns:[/recommend .*(friend|colleague)/i, /net promoter/i, /^\s*nps\s*$/i] },
  { key:'ces', patterns:[/made it easy/i, /handle my issue/i, /resolve my issue/i, /^\s*ces\s*$/i, /customer effort/i] },
  { key:'csat', patterns:[
    /experience .*(service agent|representative)/i,
    /rate (your|the) experience/i,
    /^\s*csat\s*$/i,
    /customer satisfaction/i,
  ]},
  { key:'agentKnowledge', patterns:[/knowledge and expertise/i, /expertise of (our )?support/i, /agent knowledge/i] },
];

function findHeaderBySynonyms(headers, synonyms){
  const syns = synonyms.map(s => s.toLowerCase());
  for (const h of headers){
    const hl = h.trim().toLowerCase();
    if (syns.includes(hl)) return h;
  }
  for (const h of headers){
    const hl = h.trim().toLowerCase();
    for (const s of syns){
      if (s.length >= 10 && hl.includes(s)) return h;
      if (s.length >= 5 && s.length < 10){
        const re = new RegExp(`(?:^|[^a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?:$|[^a-z0-9])`);
        if (re.test(hl)) return h;
      }
    }
  }
  return '';
}
function isLongSurveyFormat(headers){
  if (!headers || !headers.length) return false;
  const q = findHeaderBySynonyms(headers, LONG_SURVEY_QUESTION_SYNONYMS);
  const metric = findHeaderBySynonyms(headers, LONG_SURVEY_METRIC_SYNONYMS);
  const v = findHeaderBySynonyms(headers, LONG_SURVEY_VALUE_SYNONYMS);
  const caseId = findHeaderBySynonyms(headers, LONG_SURVEY_CASE_SYNONYMS);
  // Long format = Case ID + (Question or Metric label) + response value
  return !!(caseId && v && (q || metric));
}
function classifyMetricLabel(text){
  const s = String(text || '').trim().toLowerCase();
  if (!s || isNoResponse(s)) return null;
  if (/^nps$|net promoter/.test(s)) return 'nps';
  if (/^ces$|customer effort|^effort$/.test(s)) return 'ces';
  if (/^csat$|customer satisfaction|^satisfaction$/.test(s)) return 'csat';
  if (/agent knowledge|knowledge and expertise|^knowledge$/.test(s)) return 'agentKnowledge';
  return null;
}
function classifyQuestionMetric(questionText){
  const q = String(questionText || '').trim();
  if (!q || isNoResponse(q)) return null;
  // Open-text follow-ups are not scored metrics.
  if (/tell us more|reason for your score|additional comments|^comments$|open text/i.test(q)) return null;
  const fromLabel = classifyMetricLabel(q);
  if (fromLabel) return fromLabel;
  for (const rule of QUESTION_METRIC_RULES){
    if (rule.patterns.some(re => re.test(q))) return rule.key;
  }
  return null;
}
function resolveRowMetric(row, qCol, metricCol){
  if (metricCol){
    const fromMetric = classifyMetricLabel(row[metricCol]);
    if (fromMetric) return fromMetric;
  }
  if (qCol) return classifyQuestionMetric(row[qCol]);
  return null;
}
function npsLabelToScore(label){
  const s = String(label || '').trim().toLowerCase();
  if (!s || isNoResponse(s)) return null;
  if (s.includes('promoter')) return 10;
  if (s.includes('passive')) return 8;
  if (s.includes('detractor')) return 3;
  return null;
}
/* Group by Case ID; map each question/metric row's response value into CES/NPS/CSAT. */
function pivotLongSurvey(rawRows){
  const rowsIn = (rawRows || []).filter(r => Object.values(r).some(v => String(v).trim() !== ''));
  if (!rowsIn.length) return { rows:[], meta:null };
  const headers = Object.keys(rowsIn[0]);
  const qCol = findHeaderBySynonyms(headers, LONG_SURVEY_QUESTION_SYNONYMS);
  const metricCol = findHeaderBySynonyms(headers, LONG_SURVEY_METRIC_SYNONYMS);
  const vCol = findHeaderBySynonyms(headers, LONG_SURVEY_VALUE_SYNONYMS);
  const caseCol = findHeaderBySynonyms(headers, LONG_SURVEY_CASE_SYNONYMS);
  if (!vCol || !caseCol || (!qCol && !metricCol)) {
    return { rows:rowsIn, meta:null };
  }

  const dateCol = findHeaderBySynonyms(headers, LONG_SURVEY_DATE_SYNONYMS);
  const npsResultCol = findHeaderBySynonyms(headers, ['nps result','nps category','nps band','nps label']);
  const cesScoreCol = findHeaderBySynonyms(headers, ['ces score']);
  const csatScoreCol = findHeaderBySynonyms(headers, ['csat score']);
  const sourceCol = findHeaderBySynonyms(headers, ['source','platform type','channel']);

  const groups = new Map();
  rowsIn.forEach((row, idx) => {
    const caseId = String(row[caseCol] ?? '').trim();
    const key = caseId || `__nocase_${idx}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  });

  const wide = [];
  let mappedQuestions = 0;
  for (const [caseId, group] of groups){
    if (caseId.startsWith('__nocase_')) continue; // require a Case ID
    const first = group[0];
    let dateVal = '';
    if (dateCol){
      for (const r of group){
        const d = r[dateCol];
        if (!isNoResponse(d)){ dateVal = d; break; }
      }
    }
    const out = {
      Date: dateVal,
      'Case ID': caseId,
      Responded: 'Y',
      CES: '',
      CSAT: '',
      NPS: '',
      'Agent Knowledge': '',
      'Platform Type': sourceCol ? first[sourceCol] : '',
      'Issue Type': '',
      'Issue Sub-Type': '',
    };

    const takeFirstNum = (col) => {
      if (!col) return null;
      for (const r of group){
        const n = parseNum(r[col]);
        if (n != null) return n;
      }
      return null;
    };
    // Optional pre-pivoted score columns on the sheet (repeated per question row)
    const cesWide = takeFirstNum(cesScoreCol);
    const csatWide = takeFirstNum(csatScoreCol);
    if (cesWide != null) out.CES = cesWide;
    if (csatWide != null) out.CSAT = csatWide;

    for (const r of group){
      const metric = resolveRowMetric(r, qCol, metricCol);
      if (!metric) continue;
      let val = parseNum(r[vCol]);
      if (val == null && metric === 'nps' && npsResultCol){
        val = npsLabelToScore(r[npsResultCol]);
      }
      if (val == null) continue;
      mappedQuestions++;
      if (metric === 'ces' && out.CES === '') out.CES = val;
      else if (metric === 'csat' && out.CSAT === '') out.CSAT = val;
      else if (metric === 'nps' && out.NPS === '') out.NPS = val;
      else if (metric === 'agentKnowledge' && out['Agent Knowledge'] === '') out['Agent Knowledge'] = val;
    }

    if (out.CES !== '' || out.CSAT !== '' || out.NPS !== '' || out['Agent Knowledge'] !== ''){
      wide.push(out);
    }
  }
  return {
    rows: wide,
    meta: {
      longFormat: true,
      caseColumn: caseCol,
      questionColumn: qCol || '',
      metricColumn: metricCol || '',
      valueColumn: vCol,
      sourceRows: rowsIn.length,
      responseRows: wide.length,
      mappedQuestionRows: mappedQuestions,
    },
  };
}
function prepareSurveyRows(rawRows){
  const clean = (rawRows || []).filter(r => Object.values(r).some(v => String(v).trim() !== ''));
  if (!clean.length) return { rows:[], headers:[], longFormat:false, sourceRows:0, meta:null };
  const headers = Object.keys(clean[0]);
  if (!isLongSurveyFormat(headers)){
    return { rows:clean, headers, longFormat:false, sourceRows:clean.length, meta:null };
  }
  const pivoted = pivotLongSurvey(clean);
  const wide = pivoted.rows || [];
  const wideHeaders = wide.length ? Object.keys(wide[0]) : ['Date','Case ID','CES','CSAT','NPS','Agent Knowledge'];
  return {
    rows: wide,
    headers: wideHeaders,
    longFormat: true,
    sourceRows: clean.length,
    meta: pivoted.meta,
  };
}

/* ---------- auto-map headers -> fields for one channel ---------- */
function guessMapping(channel, headers){
  const defs = FIELD_DEFS[channel];
  const used = new Set(), map = {};
  for (const def of defs){
    let found = '';
    // 1) Exact header match (case-insensitive)
    for (const h of headers){ if(used.has(h)) continue;
      if (def.synonyms.includes(h.trim().toLowerCase())){ found=h; break; } }
    // 2) Substring match — only for longer phrases so short tokens like
    //    "csat" / "nps" / "ces" do not steal "CSAT Positive" etc.
    //    Also allow whole-word matches for medium tokens (e.g. "opened").
    if (!found) for (const h of headers){ if(used.has(h)) continue;
      const hl=h.trim().toLowerCase();
      if (def.synonyms.some(s=>{
        if (s.length >= 10 && hl.includes(s)) return true;
        if (s.length >= 5 && s.length < 10){
          const re = new RegExp(`(?:^|[^a-z0-9])${s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?:$|[^a-z0-9])`);
          return re.test(hl);
        }
        return false;
      })){ found=h; break; } }
    if (found) used.add(found);
    map[def.key] = found;
  }
  return map;
}

/* Human-readable mapping quality for upload feedback.
   Pass `headers` (source column names) to also surface unrecognized columns
   that were not mapped to any canonical field. */
function describeMapping(channel, mapping, headers){
  const defs = FIELD_DEFS[channel] || [];
  const mapped = defs.filter(d => mapping[d.key]);
  const required = defs.filter(d => d.required);
  const missingRequired = required.filter(d => !mapping[d.key]);
  const optionalMapped = mapped.filter(d => !d.required).length;
  const optionalTotal = defs.filter(d => !d.required).length;
  const usedHeaders = new Set(Object.values(mapping).filter(Boolean));
  const unrecognizedHeaders = (headers || []).filter(h => !usedHeaders.has(h));
  const fields = defs.map(d => {
    const header = mapping[d.key] || '';
    const matched = !!header;
    let status = 'mapped';
    if (!matched) status = d.required ? 'missing-required' : 'unmapped';
    return {
      key: d.key, label: d.label, required: !!d.required,
      header, matched, status,
    };
  });
  return {
    channel,
    mapped: mapped.length,
    total: defs.length,
    requiredOk: missingRequired.length === 0,
    missingRequired: missingRequired.map(d => d.label),
    optionalMapped,
    optionalTotal,
    unrecognizedHeaders,
    unrecognizedCount: unrecognizedHeaders.length,
    unmappedCount: fields.filter(f => !f.matched).length,
    fields,
  };
}

/* Guess + describe in one call — use to review auto-mapping for a channel. */
function inspectMapping(channel, headers){
  const mapping = guessMapping(channel, headers || []);
  return { mapping, ...describeMapping(channel, mapping, headers || []) };
}

/* ---------- normalize raw rows -> typed rows for one channel ---------- */
function normalizeRows(channel, rawRows, mapping){
  const get = (row,key)=> mapping[key] ? row[mapping[key]] : undefined;
  return rawRows.map(row=>{
    const t = {
      time: parseDateVal(get(row,'created')),
      platformType: String(get(row,'platformType') ?? '').trim() || '(unspecified)',
      issueType:    String(get(row,'issueType')    ?? '').trim() || '(unspecified)',
      issueSubType: String(get(row,'issueSubType') ?? '').trim() || '(unspecified)',
    };
    if (channel === 'calls' || channel === 'chats'){
      t.offered   = parseBool(get(row,'offered'));
      t.handled   = parseBool(get(row,'handled'));
      t.abandoned = parseBool(get(row, channel==='chats' ? 'overflowed' : 'abandoned'));
      t.warm      = parseNum(get(row,'warmTransfer'));   if (t.warm==null) t.warm = parseBool(get(row,'warmTransfer'))?1:(get(row,'warmTransfer')!=null?0:null);
      t.direct    = parseNum(get(row,'directTransfer')); if (t.direct==null) t.direct = parseBool(get(row,'directTransfer'))?1:(get(row,'directTransfer')!=null?0:null);
      t.sla       = parseBool(get(row,'sla'));
      const talk=parseNum(get(row,'talk')), hold=parseNum(get(row,'hold')), wrap=parseNum(get(row,'wrap'));
      const pre  = parseNum(get(row,'handleTime'));
      if (pre != null) t.handleSec = pre;
      else if (talk!=null || hold!=null || wrap!=null) t.handleSec = (talk||0)+(hold||0)+(wrap||0);
      else t.handleSec = null;
      if (channel === 'chats') t.chatMsgs = parseNum(get(row,'chatMsgs'));
    } else if (channel === 'cases'){
      t.closed        = parseDateVal(get(row,'closed'));
      t.status        = String(get(row,'status') ?? '').trim();
      t.firstResponse = parseDateVal(get(row,'firstResponse'));
      t.agentAssigned = parseDateVal(get(row,'agentAssigned'));
      t.emailCount    = parseNum(get(row,'emailCount'));
      t.avgTimeBetween= parseNum(get(row,'avgTimeBetween'));
      t.reopened      = parseBool(get(row,'reopened'));
      t.transferredIn = parseBool(get(row,'transferredIn'));
      t.transferredOut= parseBool(get(row,'transferredOut'));
      t.sla           = parseBool(get(row,'sla'));
      // "closed" truth: explicit closed date, or status text
      const closedByStatus = /clos/i.test(t.status);
      t.isClosed = !!t.closed || closedByStatus;
    } else if (channel === 'survey'){
      t.responded   = parseBool(get(row,'responded'));
      t.cesPositive = parseBool(get(row,'cesPositive'));
      t.ces         = parseNum(get(row,'ces'));
      t.csatPositive= parseBool(get(row,'csatPositive'));
      t.csat        = parseNum(get(row,'csat'));
      t.nps         = parseNum(get(row,'nps'));
      t.agentKnowledge = parseNum(get(row,'agentKnowledge'));
      if (t.responded == null) {
        t.responded = (t.cesPositive!=null || t.ces!=null || t.csatPositive!=null || t.csat!=null || t.nps!=null || t.agentKnowledge!=null);
      }

      /* Voice of Customer category grouping (see VOC thresholds).
         Raw scores win when present; otherwise use pre-classified Y/N flags. */
      if (t.ces != null){
        t.cesBand = classifyCes(t.ces);
        t.cesPositive = t.cesBand === 'easy';
      } else if (t.cesPositive != null){
        t.cesBand = t.cesPositive ? 'easy' : 'not_easy';
      } else t.cesBand = null;

      if (t.csat != null){
        t.csatBand = classifyCsat(t.csat);
        t.csatPositive = t.csatBand === 'satisfied';
      } else if (t.csatPositive != null){
        t.csatBand = t.csatPositive ? 'satisfied' : 'not_satisfied';
      } else t.csatBand = null;

      t.npsBand = classifyNps(t.nps);
      /* Agent Knowledge uses the same 1–5 top-2 box as CSAT (4–5 positive). */
      t.agentKnowledgeBand = t.agentKnowledge == null ? null : classifyCsat(t.agentKnowledge);
    }
    return t;
  }).filter(t => t.time instanceof Date && !isNaN(t.time));
}

/* ---------- small reduce helpers ---------- */
function avg(nums){ return nums.length ? nums.reduce((a,b)=>a+b,0)/nums.length : null; }
function rate(rows, pred, denomPred){
  const denom = denomPred ? rows.filter(denomPred) : rows;
  if (!denom.length) return null;
  return 100 * denom.filter(pred).length / denom.length;
}
function count(rows, pred){ return rows.filter(pred).length; }
function sameCalDay(a,b){ return a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth() && a.getDate()===b.getDate(); }
function dayDiff(a,b){ return (b-a)/86400000; }        // days
function hourDiff(a,b){ return (b-a)/3600000; }        // hours

// treat a call/chat as "offered" when the offered flag is true OR unmapped (every row counts)
const isOffered = r => r.offered !== false;
const isHandled = r => r.handled === true || (r.handled==null && r.abandoned!==true);

/* ============================================================================
   VOICE OF CUSTOMER — category grouping + formulas
   NPS  (0–10): Promoters 9–10 · Passives 7–8 · Detractors 0–6
                NPS = %Promoters − %Detractors  (integer −100…+100)
   CSAT (1–5):  Satisfied 4–5 · else Neutral/Dissatisfied
                CSAT% = Satisfied ÷ respondents × 100  (top-2 box)
   CES  (1–7):  Easy 6–7 · else Neutral/Difficult
                CES%  = Easy ÷ respondents × 100  (top-2 box)
============================================================================ */
const VOC = {
  npsPromoterMin: 9,
  npsPassiveMin: 7,
  csatSatisfiedMin: 4,
  cesEasyMin: 6,
};
function classifyNps(score){
  if (score == null || isNaN(score)) return null;
  if (score >= VOC.npsPromoterMin) return 'promoter';
  if (score >= VOC.npsPassiveMin) return 'passive';
  return 'detractor';
}
function classifyCsat(score){
  if (score == null || isNaN(score)) return null;
  return score >= VOC.csatSatisfiedMin ? 'satisfied' : 'not_satisfied';
}
function classifyCes(score){
  if (score == null || isNaN(score)) return null;
  return score >= VOC.cesEasyMin ? 'easy' : 'not_easy';
}
function surveyRespondents(rows, bandKey){
  return rows.filter(r => r.responded === true && r[bandKey] != null);
}
function scoreNps(rows){
  const d = surveyRespondents(rows, 'npsBand');
  if (!d.length) return null;
  const prom = d.filter(r => r.npsBand === 'promoter').length;
  const det  = d.filter(r => r.npsBand === 'detractor').length;
  // Passives count in the denominator only — they dilute toward zero.
  return 100 * (prom - det) / d.length;
}
function scoreCsat(rows){
  const d = surveyRespondents(rows, 'csatBand');
  if (!d.length) return null;
  return 100 * d.filter(r => r.csatBand === 'satisfied').length / d.length;
}
function scoreCes(rows){
  const d = surveyRespondents(rows, 'cesBand');
  if (!d.length) return null;
  return 100 * d.filter(r => r.cesBand === 'easy').length / d.length;
}
function scoreAgentKnowledge(rows){
  const d = surveyRespondents(rows, 'agentKnowledgeBand');
  if (!d.length) return null;
  return 100 * d.filter(r => r.agentKnowledgeBand === 'satisfied').length / d.length;
}
function avgCes(rows){
  const d = rows.filter(r => r.responded === true && r.ces != null);
  if (!d.length) return null;
  return avg(d.map(r => r.ces));
}
function npsDistribution(rows){
  const d = surveyRespondents(rows, 'npsBand');
  return {
    promoters: d.filter(r => r.npsBand === 'promoter').length,
    passives:  d.filter(r => r.npsBand === 'passive').length,
    detractors:d.filter(r => r.npsBand === 'detractor').length,
    responses: d.length,
  };
}
function csatDistribution(rows){
  const d = surveyRespondents(rows, 'csatBand');
  return {
    satisfied: d.filter(r => r.csatBand === 'satisfied').length,
    other:     d.filter(r => r.csatBand === 'not_satisfied').length,
    responses: d.length,
  };
}
function cesDistribution(rows){
  const d = surveyRespondents(rows, 'cesBand');
  return {
    easy: d.filter(r => r.cesBand === 'easy').length,
    other:d.filter(r => r.cesBand === 'not_easy').length,
    responses: d.length,
  };
}
function agentKnowledgeDistribution(rows){
  const d = surveyRespondents(rows, 'agentKnowledgeBand');
  return {
    satisfied: d.filter(r => r.agentKnowledgeBand === 'satisfied').length,
    other:     d.filter(r => r.agentKnowledgeBand === 'not_satisfied').length,
    responses: d.length,
  };
}

/* ============================================================================
   KPI CATALOG — 31 KPIs from BRD §4, grouped by channel
   format: int | pct | hours | days | minutes | hms | nps
============================================================================ */
const KPIS = [
  /* ---------- 4.1 CALLS ---------- */
  { id:'calls_offered',   channel:'calls', label:'Calls Offered',   unit:'calls', format:'int', higherBetter:null,
    reduce: rows => count(rows, isOffered) },
  { id:'calls_handled',   channel:'calls', label:'Calls Handled',   unit:'calls', format:'int', higherBetter:true,
    reduce: rows => count(rows, isHandled) },
  { id:'calls_abandoned', channel:'calls', label:'Calls Abandoned', unit:'calls', format:'int', higherBetter:false,
    reduce: rows => count(rows, r=>r.abandoned===true) },
  { id:'calls_transferred', channel:'calls', label:'Calls Transferred', unit:'transfers', format:'int', higherBetter:null,
    reduce: rows => { const s=rows.reduce((a,r)=>a+(r.warm||0)+(r.direct||0),0); return s; } },
  { id:'calls_sla', channel:'calls', label:'Service Level (SLA %)', unit:'answered within SLA', format:'pct', higherBetter:true, target:80,
    reduce: rows => { const off=count(rows,isOffered); if(!off) return null; return 100*count(rows,r=>r.sla===true)/off; } },
  { id:'calls_abandon_pct', channel:'calls', label:'Abandoned %', unit:'of offered', format:'pct', higherBetter:false, target:5,
    reduce: rows => { const off=count(rows,isOffered); if(!off) return null; return 100*count(rows,r=>r.abandoned===true)/off; } },
  { id:'calls_aht', channel:'calls', label:'Average Handling Time', unit:'AHT', format:'hms', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.handleSec!=null && r.handleSec>0).map(r=>r.handleSec)) },

  /* ---------- 4.2 CHATS ---------- */
  { id:'chats_offered',   channel:'chats', label:'Chats Offered',   unit:'chats', format:'int', higherBetter:null,
    reduce: rows => count(rows, isOffered) },
  { id:'chats_handled',   channel:'chats', label:'Chats Handled',   unit:'chats', format:'int', higherBetter:true,
    reduce: rows => count(rows, isHandled) },
  { id:'chats_overflowed', channel:'chats', label:'Chats Overflowed', unit:'chats', format:'int', higherBetter:false,
    reduce: rows => count(rows, r=>r.abandoned===true) },
  { id:'chats_transferred', channel:'chats', label:'Chats Transferred', unit:'transfers', format:'int', higherBetter:null,
    reduce: rows => rows.reduce((a,r)=>a+(r.warm||0)+(r.direct||0),0) },
  { id:'chats_sla', channel:'chats', label:'Service Level (SLA %)', unit:'answered within SLA', format:'pct', higherBetter:true, target:80,
    reduce: rows => { const off=count(rows,isOffered); if(!off) return null; return 100*count(rows,r=>r.sla===true)/off; } },
  { id:'chats_overflow_pct', channel:'chats', label:'Overflow %', unit:'of offered', format:'pct', higherBetter:false, target:8,
    reduce: rows => { const off=count(rows,isOffered); if(!off) return null; return 100*count(rows,r=>r.abandoned===true)/off; } },
  { id:'chats_aht', channel:'chats', label:'Average Handling Time', unit:'AHT', format:'hms', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.handleSec!=null && r.handleSec>0).map(r=>r.handleSec)) },
  { id:'chats_msgs', channel:'chats', label:'Average Messages per Chat', unit:'messages', format:'decimal', higherBetter:null,
    reduce: rows => avg(rows.filter(r=>r.chatMsgs!=null && r.chatMsgs>0).map(r=>r.chatMsgs)) },

  /* ---------- 4.3 CASES ---------- */
  { id:'cases_offered', channel:'cases', label:'Cases Offered', unit:'cases', format:'int', higherBetter:null,
    reduce: rows => rows.length },
  { id:'cases_closed', channel:'cases', label:'Cases Closed', unit:'cases', format:'int', higherBetter:true,
    reduce: rows => count(rows, r=>r.isClosed) },
  { id:'cases_frt', channel:'cases', label:'First Response Time (FRT)', unit:'from case creation', format:'hours', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.firstResponse && r.firstResponse>=r.time).map(r=>hourDiff(r.time,r.firstResponse))) },
  { id:'cases_fdr', channel:'cases', label:'First Day Resolution %', unit:'closed ≤ 1 day', format:'pct', higherBetter:true, target:60,
    reduce: rows => rate(rows, r=>r.closed && dayDiff(r.time,r.closed)<=1, r=>!!r.closed) },
  { id:'cases_resolution', channel:'cases', label:'Resolution Time', unit:'from creation', format:'days', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.closed && r.closed>=r.time).map(r=>dayDiff(r.time,r.closed))) },
  { id:'cases_frt_assigned', channel:'cases', label:'FRT from Agent Assignment', unit:'from assignment', format:'hours', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.firstResponse && r.agentAssigned && r.firstResponse>=r.agentAssigned).map(r=>hourDiff(r.agentAssigned,r.firstResponse))) },
  { id:'cases_fdr_assigned', channel:'cases', label:'First Day Resolution from Assignment %', unit:'closed ≤ 1 day of assign', format:'pct', higherBetter:true, target:60,
    reduce: rows => rate(rows, r=>r.closed && r.agentAssigned && dayDiff(r.agentAssigned,r.closed)<=1, r=>!!(r.closed && r.agentAssigned)) },
  { id:'cases_resolution_assigned', channel:'cases', label:'Resolution Time from Assignment', unit:'from assignment', format:'days', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.closed && r.agentAssigned && r.closed>=r.agentAssigned).map(r=>dayDiff(r.agentAssigned,r.closed))) },
  { id:'cases_time_between', channel:'cases', label:'Average Time Between Emails', unit:'customer→agent gap', format:'hours', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.avgTimeBetween!=null).map(r=>r.avgTimeBetween)) },
  { id:'cases_emails', channel:'cases', label:'Average Emails per Case', unit:'emails', format:'decimal', higherBetter:false,
    reduce: rows => avg(rows.filter(r=>r.emailCount!=null).map(r=>r.emailCount)) },
  { id:'cases_transfer_in', channel:'cases', label:'Tickets Transferred In', unit:'to Tech Support', format:'int', higherBetter:null,
    reduce: rows => count(rows, r=>r.transferredIn===true) },
  { id:'cases_transfer_out', channel:'cases', label:'Tickets Transferred Out', unit:'from Tech Support', format:'int', higherBetter:null,
    reduce: rows => count(rows, r=>r.transferredOut===true) },
  { id:'cases_reopened', channel:'cases', label:'Reopened Cases', unit:'cases', format:'int', higherBetter:false,
    reduce: rows => count(rows, r=>r.reopened===true) },
  { id:'cases_return_rate', channel:'cases', label:'Return Rate %', unit:'reopened ÷ offered', format:'pct', higherBetter:false, target:5,
    reduce: rows => rows.length ? 100*count(rows,r=>r.reopened===true)/rows.length : null },

  /* ---------- 4.3 SURVEY (CSAT / CES / NPS) — Voice of Customer ---------- */
  { id:'survey_ces', channel:'survey', label:'Customer Effort Score (CES %)', unit:'easy (6–7) ÷ respondents', format:'pct', higherBetter:true, target:80,
    reduce: scoreCes },
  { id:'survey_csat', channel:'survey', label:'Customer Satisfaction (CSAT %)', unit:'satisfied (4–5) ÷ respondents', format:'pct', higherBetter:true, target:85,
    reduce: scoreCsat },
  { id:'survey_nps', channel:'survey', label:'Net Promoter Score (NPS)', unit:'% promoters − % detractors', format:'nps', higherBetter:true,
    reduce: scoreNps },
  { id:'survey_agent_knowledge', channel:'survey', label:'Agent Knowledge %', unit:'positive (4–5) ÷ respondents', format:'pct', higherBetter:true, target:85,
    reduce: scoreAgentKnowledge },
];

const KPIS_BY_CHANNEL = channel => KPIS.filter(k=>k.channel===channel);
const KPI_BY_ID = id => KPIS.find(k=>k.id===id);

/* ---------- time bucketing at a chosen grain ---------- */
/* Local calendar parts only — avoid toISOString UTC day-shift near midnight. */
function ymdLocal(d){
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function grainKey(grain, d){
  const y=d.getFullYear();
  if (grain==='daily')   return ymdLocal(d);
  if (grain==='weekly'){ const dt=new Date(d.getFullYear(), d.getMonth(), d.getDate()); const day=(dt.getDay()+6)%7; dt.setDate(dt.getDate()-day); return ymdLocal(dt); }
  if (grain==='monthly') return y+'-'+String(d.getMonth()+1).padStart(2,'0');
  if (grain==='quarterly') return y+'-Q'+(Math.floor(d.getMonth()/3)+1);
  if (grain==='annual')  return String(y);
  return y+'-'+String(d.getMonth()+1).padStart(2,'0');
}
function grainLabel(grain, key){
  if (grain==='daily' || grain==='weekly'){ const d=new Date(key); return d.toLocaleDateString('en-US',{month:'short',day:'numeric'}); }
  if (grain==='monthly'){ const p=key.split('-'); return new Date(p[0],p[1]-1,1).toLocaleDateString('en-US',{month:'short',year:'2-digit'}); }
  if (grain==='quarterly'){ const p=key.split('-Q'); return `Q${p[1]} '${String(p[0]).slice(2)}`; }
  if (grain==='annual') return key;
  return key;
}
// auto-pick a sensible default grain from the data span
function autoGrain(dates){
  if (!dates.length) return 'monthly';
  const s=dates.slice().sort((a,b)=>a-b);
  const span=(s[s.length-1]-s[0])/86400000;
  if (span<=21) return 'daily';
  if (span<=120) return 'weekly';
  if (span<=730) return 'monthly';
  if (span<=1825) return 'quarterly';
  return 'annual';
}

/* ---------- compute one KPI: headline + trend(at grain) + breakdowns ---------- */
function computeKpi(kpi, rows, grain){
  const headline = roundVal(kpi, kpi.reduce(rows));
  const dated = rows.filter(r=>r.time);
  const g = grain || autoGrain(dated.map(r=>r.time));

  let trend = null;
  if (dated.length){
    const groups = {};
    dated.forEach(r=>{ const k=grainKey(g,r.time); (groups[k]=groups[k]||[]).push(r); });
    const keys = Object.keys(groups).sort();
    trend = { grain:g, labels: keys.map(k=>grainLabel(g,k)),
      values: keys.map(k=>roundVal(kpi, kpi.reduce(groups[k]))) };
  }

  const breakdowns = {};
  DRILL_DIMS.forEach(dim=>{
    const groups = {};
    rows.forEach(r=>{ const v=r[dim.key]||'(unspecified)'; (groups[v]=groups[v]||[]).push(r); });
    let entries = Object.entries(groups)
      .map(([name,rs])=>({ name, n:rs.length, value:roundVal(kpi, kpi.reduce(rs)) }))
      .filter(e=>e.value!=null)
      .sort((a,b)=>b.n-a.n)
      .slice(0,12);
    breakdowns[dim.key] = { labels: entries.map(e=>e.name), values: entries.map(e=>e.value) };
  });

  return { id:kpi.id, headline, grain:g, trend, breakdowns };
}

function roundVal(kpi, v){
  if (v == null) return null;
  switch (kpi.format){
    case 'int':     return Math.round(v);
    case 'nps':     return Math.round(v);
    case 'hms':     return Math.round(v);         // seconds
    case 'pct': case 'hours': case 'days': case 'minutes': case 'decimal':
      return Math.round(v*10)/10;
    default: return v;
  }
}

/* ---------- display formatting ---------- */
function pad2(n){ return String(n).padStart(2,'0'); }
function formatValue(kpi, v){
  if (v == null) return '—';
  switch (kpi.format){
    case 'int':     return Math.round(v).toLocaleString();
    case 'pct':     return (Math.round(v*10)/10) + '%';
    case 'nps':     return (v>0?'+':'') + Math.round(v);
    case 'decimal': return (Math.round(v*10)/10).toFixed(1);
    case 'days':    return (Math.round(v*10)/10).toFixed(1) + ' d';
    case 'hours':   {
      if (v < 1) return Math.round(v*60) + ' min';
      return (Math.round(v*10)/10).toFixed(1) + ' h';
    }
    case 'minutes': return (Math.round(v*10)/10).toFixed(1) + ' min';
    case 'hms':     { const s=Math.round(v); const h=Math.floor(s/3600), m=Math.floor((s%3600)/60), ss=s%60;
                      return (h>0? h+':'+pad2(m)+':'+pad2(ss) : m+':'+pad2(ss)); }
    default: return String(v);
  }
}
// short axis formatter for charts (no unit suffix noise on ticks)
function axisValue(kpi, v){
  if (v==null) return '';
  if (kpi.format==='hms'){ const s=Math.round(v); const m=Math.floor(s/60); return m+'m'; }
  return formatValue(kpi, v);
}

/* ---------- exports ---------- */
const API = {
  CHANNELS, CHANNEL_LABEL, GRAINS, FIELD_DEFS, DRILL_DIMS, KPIS,
  KPIS_BY_CHANNEL, KPI_BY_ID,
  guessMapping, describeMapping, inspectMapping, normalizeRows, computeKpi, formatValue, axisValue, autoGrain,
  grainKey, grainLabel,
  parseDateVal, parseBool, parseNum,
  VOC, classifyNps, classifyCsat, classifyCes,
  scoreNps, scoreCsat, scoreCes, scoreAgentKnowledge, avgCes,
  npsDistribution, csatDistribution, cesDistribution, agentKnowledgeDistribution,
  isNoResponse, isLongSurveyFormat, classifyQuestionMetric, classifyMetricLabel,
  pivotLongSurvey, prepareSurveyRows,
};
root.KPI = API;
if (typeof module !== 'undefined' && module.exports) module.exports = API;

})(typeof window !== 'undefined' ? window : globalThis);
