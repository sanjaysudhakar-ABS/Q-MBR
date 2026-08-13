'use strict';
/* ============================================================================
   app.js — Support KPI board controller (v2).

   Loads Cases / Surveys / Calls / Chats exports (CSV or XLSX), computes all
   metrics with kpi.js at the selected grain + drill filters, and renders one
   interactive tile per metric: switchable chart type, hover values, target
   status, and per-metric PNG export. Charts show on-mark values; each tile
   has an editable Target field (persisted locally). Editable column-mapping
   panel on upload and channel coverage chips for what is loaded.
============================================================================ */
const KPI = window.KPI, KC = window.KPICharts;

const CH = {
  calls:  { label:'Calls',  source:'Zoom',        upload:'Zoom Calls export' },
  chats:  { label:'Chats',  source:'Zoom',        upload:'Zoom Chats export' },
  cases:  { label:'Cases',  source:'Salesforce',  upload:'Salesforce Cases export' },
  survey: { label:'Voice of Customer', source:'Survey export', upload:'Survey export (wide or long format)' },
};
const GROUP_ORDER = ['calls','chats','cases','survey'];

const DEF = {
  calls_offered:'Calls received (entered the queue).', calls_handled:'Calls answered by agents.',
  calls_abandoned:'Calls abandoned in the queue.', calls_transferred:'Warm + direct transfers.',
  calls_sla:'% of calls answered within SLA.', calls_abandon_pct:'Abandoned ÷ offered.',
  calls_aht:'Talk + hold + wrap-up per call.',
  chats_offered:'Chats received (entered the queue).', chats_handled:'Chats answered by agents.',
  chats_overflowed:'Chats overflowed / abandoned.', chats_transferred:'Warm + direct transfers.',
  chats_sla:'% of chats answered within SLA.', chats_overflow_pct:'Overflowed ÷ offered.',
  chats_aht:'Talk + hold + wrap-up per chat.', chats_msgs:'Total messages ÷ total chats.',
  cases_offered:'Cases offered to Tech Support.', cases_closed:'Cases with status = Closed.',
  cases_frt:'First email response − case created.', cases_fdr:'% closed within 1 day of creation.',
  cases_resolution:'Avg (closed − created).', cases_frt_assigned:'First response − agent assigned.',
  cases_fdr_assigned:'% closed ≤1 day of agent assignment.', cases_resolution_assigned:'Avg (closed − assigned).',
  cases_time_between:'Avg customer→agent reply gap.', cases_emails:'Total emails ÷ total cases.',
  cases_transfer_in:'Cases moved into Tech Support.', cases_transfer_out:'Cases moved out of Tech Support.',
  cases_reopened:'Closed cases reopened on customer reply.', cases_return_rate:'Reopened ÷ offered.',
  survey_ces:'Top-2 box on a 1–7 effort scale: % scoring 6–7 on “Sectigo made it easy for me to resolve my issue.”',
  survey_csat:'Top-2 box on a 1–5 scale: % scoring 4–5 on “How would you rate your experience with your service agent?”',
  survey_nps:'% Promoters (9–10) minus % Detractors (0–6) on “How likely is it that you would recommend Sectigo…?”',
  survey_agent_knowledge:'Top-2 box on a 1–5 scale: % scoring 4–5 on “How would you rate the knowledge and expertise of our support team?”',
};

function defaultType(kpi){
  if(kpi.format==='nps' || kpi.id==='survey_ces' || kpi.id==='survey_csat' || kpi.id==='survey_agent_knowledge') return 'donut';
  if(kpi.format==='pct') return 'line';
  if(kpi.format==='hms'||kpi.format==='hours'||kpi.format==='days') return 'area';
  return 'bar';
}

const S = {
  rows:{ calls:[], chats:[], cases:[], survey:[] },
  raw:{ calls:null, chats:null, cases:null, survey:null },
  map:{ calls:null, chats:null, cases:null, survey:null },
  grain:'monthly',
  filters:{ platformType:'__ALL__', issueType:'__ALL__', issueSubType:'__ALL__' },
  types:{},
  views:{},
  win:{},
  options:{ platformType:[], issueType:[], issueSubType:[] },
  mappings:{},
  targets:{},
  mapChannel:'',
  surveyTransform:null,
  search:'',
};
const WINDOW = { daily:30, weekly:16, monthly:12, quarterly:8, annual:5 };
const TARGETS_KEY='q-mbr-kpi-targets';
const CHART_W=320, CHART_H=180;
KPI.KPIS.forEach(k=>{ S.types[k.id]=defaultType(k); });

function loadTargets(){
  try{
    const raw=localStorage.getItem(TARGETS_KEY);
    S.targets = raw ? (JSON.parse(raw)||{}) : {};
  }catch(e){ S.targets={}; }
}
function saveTargets(){
  try{ localStorage.setItem(TARGETS_KEY, JSON.stringify(S.targets)); }catch(e){}
}
/* Effective target: explicit override (incl. null = cleared) else catalog default. */
function effectiveTarget(kpi){
  if(Object.prototype.hasOwnProperty.call(S.targets, kpi.id)) return S.targets[kpi.id];
  return kpi.target==null ? null : kpi.target;
}
function effectiveKpi(kpi){
  return Object.assign({}, kpi, { target: effectiveTarget(kpi) });
}
function formatTargetDisplay(kpi, t){
  if(t==null) return '';
  if(kpi.format==='pct') return String(Math.round(t*10)/10);
  if(kpi.format==='hms'){
    const s=Math.round(t), h=Math.floor(s/3600), m=Math.floor((s%3600)/60), ss=s%60;
    return h>0 ? `${h}:${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}` : `${m}:${String(ss).padStart(2,'0')}`;
  }
  if(kpi.format==='nps') return String(Math.round(t));
  if(kpi.format==='int') return String(Math.round(t));
  return String(Math.round(t*10)/10);
}
function parseTargetInput(kpi, raw){
  const s=String(raw==null?'':raw).trim();
  if(!s) return { ok:true, value:null };
  if(kpi.format==='hms'){
    if(/^\d+:\d{1,2}(:\d{1,2})?$/.test(s)){
      const parts=s.split(':').map(Number);
      let sec=0;
      if(parts.length===3) sec=parts[0]*3600+parts[1]*60+parts[2];
      else sec=parts[0]*60+parts[1];
      return { ok:true, value:sec };
    }
    const n=parseFloat(s.replace(/,/g,''));
    if(isNaN(n) || n<0) return { ok:false };
    return { ok:true, value:n }; // treat bare number as seconds
  }
  const n=parseFloat(s.replace(/[%+,]/g,''));
  if(isNaN(n)) return { ok:false };
  return { ok:true, value:n };
}
function setKpiTarget(id, raw){
  const kpi=KPI.KPI_BY_ID(id); if(!kpi) return false;
  const parsed=parseTargetInput(kpi, raw);
  if(!parsed.ok){ setStatus(`Invalid target for ${kpi.label}.`, true); return false; }
  if(parsed.value==null) S.targets[id]=null;
  else S.targets[id]=parsed.value;
  saveTargets();
  return true;
}
function targetPlaceholder(kpi){
  if(kpi.format==='pct') return '%';
  if(kpi.format==='hms') return 'm:ss';
  if(kpi.format==='hours') return 'h';
  if(kpi.format==='days') return 'd';
  return '—';
}

/* Board shows 31 tiles; return rate is nested under Reopened. */
const BOARD_IDS = KPI.KPIS.filter(k => k.id !== 'cases_return_rate').map(k => k.id);

/* ---------- data loading ---------- */
function parseTabular(file){
  const n=file.name.toLowerCase();
  if(n.endsWith('.csv')) return new Promise((res,rej)=>Papa.parse(file,{header:true,skipEmptyLines:true,complete:r=>res(r.data),error:rej}));
  return new Promise((res,rej)=>{ const r=new FileReader();
    r.onload=()=>{ try{ const wb=XLSX.read(r.result,{type:'array',cellDates:true}); res(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''})); }catch(e){ rej(e); } };
    r.onerror=rej; r.readAsArrayBuffer(file); });
}
function ingest(channel, rawRows){
  let clean=rawRows.filter(r=>Object.values(r).some(v=>String(v).trim()!==''));
  if(!clean.length){ return { n:0, mapping:null }; }
  let longNote='';
  if(channel==='survey'){
    const prepared=KPI.prepareSurveyRows(clean);
    clean=prepared.rows;
    S.surveyTransform=prepared.meta||null;
    if(!clean.length){ return { n:0, mapping:null }; }
    if(prepared.longFormat && prepared.meta){
      longNote=` · Case ID + question transform: ${prepared.meta.sourceRows.toLocaleString()} question rows → ${prepared.meta.responseRows.toLocaleString()} cases`;
    }
  }
  const headers=Object.keys(clean[0]);
  const inspected=KPI.inspectMapping(channel, headers);
  S.raw[channel]={ headers, rows:clean };
  const result=applyChannelMapping(channel, inspected.mapping, { status:false });
  if(longNote) result.longNote=longNote;
  return result;
}
function applyChannelMapping(channel, mapping, opts){
  const raw=S.raw[channel];
  if(!raw){ return { n:0, mapping:null }; }
  const report={ mapping, ...KPI.describeMapping(channel, mapping, raw.headers) };
  S.map[channel]=mapping;
  S.rows[channel]=KPI.normalizeRows(channel, raw.rows, mapping);
  S.mappings[channel]=report;
  updateEditMappingBtn();
  renderMappingView();
  if(opts && opts.status!==false){
    const miss = !report.requiredOk ? ` · missing required: ${report.missingRequired.join(', ')}` : '';
    const unrec = report.unrecognizedCount ? ` · ${report.unrecognizedCount} unrecognized columns` : '';
    setStatus(`${CH[channel].label}: mapping updated · ${S.rows[channel].length.toLocaleString()} rows${miss}${unrec}.`,
      !report.requiredOk || !!report.unrecognizedCount);
  }
  return { n:S.rows[channel].length, mapping:report };
}
function updateFieldMapping(channel, fieldKey, header){
  const cur=S.map[channel]; if(!cur) return;
  const mapping={ ...cur };
  const next=header||'';
  if(next){
    Object.keys(mapping).forEach(k=>{ if(k!==fieldKey && mapping[k]===next) mapping[k]=''; });
  }
  mapping[fieldKey]=next;
  applyChannelMapping(channel, mapping);
  renderMappingView();
  setBusy(true);
  recomputeAsync().finally(()=>setBusy(false));
}
function resetChannelMapping(channel){
  const raw=S.raw[channel]; if(!raw) return;
  const inspected=KPI.inspectMapping(channel, raw.headers);
  applyChannelMapping(channel, inspected.mapping);
  renderMappingView();
  setBusy(true);
  recomputeAsync().finally(()=>setBusy(false));
}
function updateEditMappingBtn(){
  /* retained no-op for call sites; mapping lives on its own tab now */
}
async function loadFile(channel, file){
  try{
    setBusy(true);
    const {n, mapping, longNote}=ingest(channel, await parseTabular(file));
    const miss = mapping && !mapping.requiredOk ? ` · missing required: ${mapping.missingRequired.join(', ')}` : '';
    const opt = mapping ? ` · ${mapping.optionalMapped}/${mapping.optionalTotal} optional fields mapped` : '';
    const unrec = mapping && mapping.unrecognizedCount ? ` · ${mapping.unrecognizedCount} unrecognized columns` : '';
    const warn = !!(mapping && (!mapping.requiredOk || mapping.unrecognizedCount));
    setStatus(`${CH[channel].label}: ${n.toLocaleString()} rows loaded${longNote||''}${opt}${miss}${unrec}. Open Field mapping to review columns.`, warn);
    S.mapChannel=channel;
    renderMappingView();
    await recomputeAsync();
  }catch(e){ setStatus(`Could not read ${CH[channel].label} file: ${e.message}`, true); }
  finally{ setBusy(false); }
}
function loadSample(){
  if(typeof SAMPLE==='undefined'){ setStatus('No sample data bundled.', true); return; }
  setBusy(true);
  try{
    const cr=Papa.parse(SAMPLE.cases,{header:true,skipEmptyLines:true}).data;
    const sr=Papa.parse(SAMPLE.surveys,{header:true,skipEmptyLines:true}).data;
    ingest('cases', cr); ingest('survey', sr);
    S.rows.calls=[]; S.rows.chats=[];
    S.raw.calls=null; S.raw.chats=null;
    S.map.calls=null; S.map.chats=null;
    delete S.mappings.calls; delete S.mappings.chats;
    updateEditMappingBtn();
    setStatus(`Sample loaded: ${S.rows.cases.length.toLocaleString()} cases, ${S.rows.survey.length.toLocaleString()} surveys. Open Field mapping to review columns.`);
    S.mapChannel='cases';
    renderMappingView();
    recomputeAsync().finally(()=>setBusy(false));
  }catch(e){ setBusy(false); setStatus('Sample load failed: '+e.message, true); }
}
function clearData(){
  S.rows={ calls:[], chats:[], cases:[], survey:[] };
  S.raw={ calls:null, chats:null, cases:null, survey:null };
  S.map={ calls:null, chats:null, cases:null, survey:null };
  S.mappings={}; S.views={}; S.win={};
  S.mapChannel='';
  S.surveyTransform=null;
  S.filters={ platformType:'__ALL__', issueType:'__ALL__', issueSubType:'__ALL__' };
  S.search='';
  const search=document.getElementById('metric-search'); if(search) search.value='';
  renderMappingView();
  updateEditMappingBtn();
  setStatus('Cleared loaded data.');
  recompute();
}

/* ---------- filters & compute ---------- */
function rowMatches(r){
  const f=S.filters;
  if(f.platformType!=='__ALL__' && r.platformType!==f.platformType) return false;
  if(f.issueType!=='__ALL__' && r.issueType!==f.issueType) return false;
  if(f.issueSubType!=='__ALL__' && r.issueSubType!==f.issueSubType) return false;
  return true;
}
function segRows(channel){ return S.rows[channel].filter(rowMatches); }
function npsBands(rows){ return KPI.npsDistribution(rows); }
function buildOptions(){
  const dims=['platformType','issueType','issueSubType'];
  const counts={ platformType:{}, issueType:{}, issueSubType:{} };
  Object.values(S.rows).forEach(list=>list.forEach(r=>{
    dims.forEach(d=>{ const v=r[d]||'(unspecified)'; counts[d][v]=(counts[d][v]||0)+1; });
  }));
  dims.forEach(d=>{
    S.options[d]=Object.entries(counts[d]).sort((a,b)=>b[1]-a[1]).map(e=>e[0]);
    if(S.filters[d]!=='__ALL__' && !S.options[d].includes(S.filters[d])) S.filters[d]='__ALL__';
  });
}
function recompute(){
  buildOptions();
  S.views={}; S.win={};
  KPI.KPIS.forEach(kpi=>{ S.views[kpi.id]=KPI.computeKpi(kpi, segRows(kpi.channel), S.grain); });
  GROUP_ORDER.forEach(ch=>{ S.win[ch]=windowFor(ch); });
  renderChannelBar(); renderControls(); renderSummary(); renderBoard();
}
function recomputeAsync(){
  return new Promise(resolve=>{
    requestAnimationFrame(()=>{ recompute(); resolve(); });
  });
}
function windowFor(channel){
  const cnt={};
  segRows(channel).forEach(r=>{ if(r.time){ const k=KPI.grainKey(S.grain,r.time); cnt[k]=(cnt[k]||0)+1; } });
  const keys=Object.keys(cnt).sort();
  if(!keys.length) return {s:0,e:0};
  let e=keys.length;
  if(e>=2 && cnt[keys[e-1]] < 0.4*cnt[keys[e-2]]) e-=1;
  const N=WINDOW[S.grain]||12;
  return { s:Math.max(0,e-N), e };
}
function viewFor(kpi){
  const v=S.views[kpi.id];
  if(!v || !v.trend) return v;
  const w=S.win[kpi.channel] || {s:0, e:v.trend.labels.length};
  const labels=v.trend.labels.slice(w.s,w.e), values=v.trend.values.slice(w.s,w.e);
  let headline=null; for(let i=values.length-1;i>=0;i--){ if(values[i]!=null){ headline=values[i]; break; } }
  return { id:v.id, headline, grain:v.trend.grain, breakdowns:v.breakdowns, trend:{grain:v.trend.grain, labels, values} };
}
function hasData(channel){ return S.rows[channel].length>0; }

/* ---------- deltas & status ---------- */
function delta(kpi, view){
  const vals=(view.trend?view.trend.values:[]).filter(v=>v!=null);
  if(vals.length<2 || kpi.higherBetter==null) return {cls:'flat', txt:'— vs prior'};
  const last=vals[vals.length-1], prev=vals[vals.length-2];
  if(prev===0) return {cls:'flat', txt:'— vs prior'};
  const d=(last-prev)/Math.abs(prev)*100, imp=(kpi.higherBetter && d>=0)||(!kpi.higherBetter && d<0);
  return {cls: Math.abs(d)<0.15?'flat':(imp?'good':'bad'), txt:`${d>=0?'▲':'▼'} ${Math.abs(d).toFixed(1)}% vs prior`};
}
function statusOf(kpi, view){
  const ek=effectiveKpi(kpi);
  if(ek.target==null || view.headline==null) return {cls:'none', txt:'No target'};
  if(ek.higherBetter==null) return {cls:'none', txt:'Target '+KPI.formatValue(ek, ek.target)};
  const meets=ek.higherBetter ? view.headline>=ek.target : view.headline<=ek.target;
  const near =ek.higherBetter ? view.headline>=ek.target*0.97 : view.headline<=ek.target*1.05;
  return meets?{cls:'good',txt:'On target'}:near?{cls:'watch',txt:'Watch'}:{cls:'below',txt:'Below target'};
}
function donutOpts(kpi, view){
  if(kpi.format==='int'){
    const dim = S.filters.platformType==='__ALL__' ? 'platformType'
      : S.filters.issueType==='__ALL__' ? 'issueType' : 'issueSubType';
    return { comp: view.breakdowns ? view.breakdowns[dim] : null };
  }
  if(kpi.format==='nps') return { bands: npsBands(segRows('survey')) };
  if(kpi.id==='survey_csat'){
    const d=KPI.csatDistribution(segRows('survey'));
    return { catBands:{ headlineLabel:'CSAT', positiveLabel:'Satisfied (4–5)', otherLabel:'Neutral / Dissatisfied (1–3)',
      positive:d.satisfied, other:d.other, responses:d.responses } };
  }
  if(kpi.id==='survey_ces'){
    const d=KPI.cesDistribution(segRows('survey'));
    return { catBands:{ headlineLabel:'CES', positiveLabel:'Easy (6–7)', otherLabel:'Neutral / Difficult (1–5)',
      positive:d.easy, other:d.other, responses:d.responses } };
  }
  if(kpi.id==='survey_agent_knowledge'){
    const d=KPI.agentKnowledgeDistribution(segRows('survey'));
    return { catBands:{ headlineLabel:'Knowledge', positiveLabel:'Positive (4–5)', otherLabel:'Neutral / Negative (1–3)',
      positive:d.satisfied, other:d.other, responses:d.responses } };
  }
  return {};
}
function period(view){ const l=view.trend?view.trend.labels:[]; return l.length?`${l[0]} – ${l[l.length-1]}`:'—'; }
function filterLabel(){
  const parts=[];
  if(S.filters.platformType!=='__ALL__') parts.push(S.filters.platformType);
  if(S.filters.issueType!=='__ALL__') parts.push(S.filters.issueType);
  if(S.filters.issueSubType!=='__ALL__') parts.push(S.filters.issueSubType);
  return parts.length ? parts.join(' · ') : 'All segments';
}

/* ---------- board ---------- */
const TYPES=[['bar','Bar'],['line','Line'],['area','Area'],['donut','Donut']];
const ICON={
 bar:'<svg viewBox="0 0 12 12"><rect x="0" y="6" width="2.5" height="6" fill="currentColor"/><rect x="4.7" y="3" width="2.5" height="9" fill="currentColor"/><rect x="9.4" y="1" width="2.5" height="11" fill="currentColor"/></svg>',
 line:'<svg viewBox="0 0 12 12"><polyline points="0,9 4,5 7,7 12,1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
 area:'<svg viewBox="0 0 12 12"><polygon points="0,12 0,9 4,5 7,7 12,1 12,12" fill="currentColor" opacity="0.85"/></svg>',
 donut:'<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-dasharray="14 8"/></svg>'};
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function matchesSearch(kpi){
  const q=(S.search||'').trim().toLowerCase();
  if(!q) return true;
  return (kpi.label+' '+(DEF[kpi.id]||'')+' '+kpi.channel).toLowerCase().includes(q);
}

function tileHTML(kpi){
  const ek=effectiveKpi(kpi);
  const view=viewFor(kpi), type=S.types[kpi.id];
  const d=delta(kpi,view), st=statusOf(kpi,view);
  const val = view.headline==null ? '—' : KPI.formatValue(kpi, view.headline);
  const types=TYPES.map(([t,l])=>`<button data-t="${t}" class="${type===t?'on':''}" title="${l} chart" aria-label="${l} chart">${ICON[t]}</button>`).join('');
  let sub='';
  if(kpi.id==='cases_reopened'){
    const rrK=KPI.KPI_BY_ID('cases_return_rate');
    const rr=viewFor(rrK);
    if(rr && rr.headline!=null) sub=`<div class="submetric">Return rate <b>${esc(KPI.formatValue(rrK, rr.headline))}</b></div>`;
  }
  const tgtVal=formatTargetDisplay(kpi, ek.target);
  const defTxt=kpi.target==null?'none':formatTargetDisplay(kpi,kpi.target);
  const tgtTitle=`Set target for this metric (catalog default: ${defTxt}). Clear to remove.`;
  return `<div class="tile" data-id="${kpi.id}">
    <div class="thead"><div><div class="tname">${esc(kpi.label)}</div><div class="tdef">${esc(DEF[kpi.id]||kpi.unit||'')}</div>${sub}</div>
      <div class="tval">${esc(val)}<small class="${d.cls}">${d.txt}</small></div></div>
    <div class="chart">${KC.chartSVG(ek, view, type, CHART_W, CHART_H, donutOpts(kpi,view))}</div>
    <div class="tfoot"><div class="ctype">${types}</div>
      <div class="tright">
        <label class="tgt" title="${esc(tgtTitle)}"><span>Target</span>
          <input class="tgt-input" type="text" inputmode="decimal" data-id="${esc(kpi.id)}" value="${esc(tgtVal)}" placeholder="${esc(targetPlaceholder(kpi))}" aria-label="Target for ${esc(kpi.label)}"/>
        </label>
        <span class="status ${st.cls}"><span class="sd"></span>${st.txt}</span>
        <button class="pngbtn" title="Download this metric as PNG">PNG</button></div></div>
  </div>`;
}
function emptyTileHTML(kpi){
  return `<div class="tile empty" data-id="${kpi.id}">
    <div class="thead"><div><div class="tname">${esc(kpi.label)}</div><div class="tdef">${esc(DEF[kpi.id]||'')}</div></div></div>
    <div class="chart nodata"><span>No data — upload the ${esc(CH[kpi.channel].upload)}</span></div>
    <div class="tfoot"><span class="status none"><span class="sd"></span>Awaiting data</span></div>
  </div>`;
}
function renderBoard(){
  const root=document.getElementById('board'); if(!root) return;
  if(!GROUP_ORDER.some(g=>hasData(g))){
    root.innerHTML=`<div class="welcome">
      <h2>Build your support board</h2>
      <p>Load the bundled Cases + Surveys sample, or upload your own Zoom / Salesforce / SurveyMonkey exports (.csv, .xlsx).</p>
      <div class="actions">
        <button class="btn" id="welcome-sample">Load sample data</button>
        <label class="btn secondary lbl-upl" style="display:inline-flex;align-items:center;">Upload Cases… <input type="file" id="f-cases-welcome" accept=".csv,.xlsx,.xls"></label>
      </div>
    </div>`;
    const ws=document.getElementById('welcome-sample'); if(ws) ws.onclick=loadSample;
    const fw=document.getElementById('f-cases-welcome'); if(fw) fw.onchange=e=>{ if(e.target.files[0]) loadFile('cases', e.target.files[0]); };
    return;
  }
  root.innerHTML='';
  let anyVisible=false;
  GROUP_ORDER.forEach(ch=>{
    const kpis=KPI.KPIS_BY_CHANNEL(ch).filter(k=>BOARD_IDS.includes(k.id) && matchesSearch(k));
    if(!kpis.length) return;
    anyVisible=true;
    const grid=document.createElement('div'); grid.className='grid';
    grid.innerHTML=kpis.map(k=>hasData(ch)?tileHTML(k):emptyTileHTML(k)).join('');
    const sec=document.createElement('div');
    const filtered=hasData(ch)?segRows(ch).length:0;
    const total=S.rows[ch].length;
    const filtNote = hasData(ch) && filtered!==total ? ` · ${filtered.toLocaleString()} filtered` : '';
    sec.innerHTML=`<div class="sec"><h2>${ch==='survey'?'Voice of Customer':CH[ch].label}</h2>
      <span class="cnt">${kpis.length} metrics${filtNote}</span><span class="rule"></span>
      <span class="src">${esc(CH[ch].source)}${hasData(ch)?'':' · no data'}</span></div>`;
    sec.appendChild(grid); root.appendChild(sec);
  });
  if(!anyVisible){
    root.innerHTML=`<div class="welcome"><h2>No metrics match</h2><p>Try a different search term.</p></div>`;
  }
}
function rerenderTile(tile){
  const kpi=KPI.KPI_BY_ID(tile.dataset.id), ek=effectiveKpi(kpi), view=viewFor(kpi), type=S.types[kpi.id];
  tile.querySelector('.chart').innerHTML=KC.chartSVG(ek, view, type, CHART_W, CHART_H, donutOpts(kpi,view));
  tile.querySelectorAll('.ctype button').forEach(b=>b.classList.toggle('on', b.dataset.t===type));
  const st=statusOf(kpi,view);
  const statusEl=tile.querySelector('.status');
  if(statusEl){ statusEl.className='status '+st.cls; statusEl.innerHTML=`<span class="sd"></span>${st.txt}`; }
}
function refreshTile(id){
  const tile=document.querySelector(`.tile[data-id="${id}"]`);
  if(!tile || tile.classList.contains('empty')) return;
  const kpi=KPI.KPI_BY_ID(id);
  const next=document.createElement('div');
  next.innerHTML=tileHTML(kpi);
  tile.replaceWith(next.firstElementChild);
}

/* ---------- chrome ---------- */
function renderChannelBar(){
  const el=document.getElementById('channel-bar'); if(!el) return;
  el.innerHTML=GROUP_ORDER.map(ch=>{
    const n=S.rows[ch].length;
    return `<span class="ch-pill ${n?'on':''}"><span>${esc(CH[ch].label)}</span>${n?`<span class="n">${n.toLocaleString()}</span>`:`<span class="off">not loaded</span>`}</span>`;
  }).join('');
}
function renderSummary(){
  const el=document.getElementById('summary'); if(!el) return;
  if(!GROUP_ORDER.some(hasData)){ el.hidden=true; el.innerHTML=''; return; }
  let good=0, watch=0, below=0, tracked=0;
  BOARD_IDS.forEach(id=>{
    const kpi=KPI.KPI_BY_ID(id); if(!hasData(kpi.channel) || effectiveTarget(kpi)==null) return;
    if(kpi.higherBetter==null) return;
    const st=statusOf(kpi, viewFor(kpi)); tracked++;
    if(st.cls==='good') good++; else if(st.cls==='watch') watch++; else if(st.cls==='below') below++;
  });
  const loaded=GROUP_ORDER.filter(hasData).length;
  const rows=GROUP_ORDER.reduce((a,ch)=>a+segRows(ch).length,0);
  el.hidden=false;
  el.innerHTML=`
    <span class="sum-chip muted"><b>${loaded}/4</b> channels · <b>${rows.toLocaleString()}</b> rows in view</span>
    <span class="sum-chip muted">${esc(filterLabel())} · ${esc(grainLabel())}</span>
    ${tracked?`<span class="sum-chip good"><span class="dot"></span><b>${good}</b> on target</span>
    <span class="sum-chip watch"><span class="dot"></span><b>${watch}</b> watch</span>
    <span class="sum-chip below"><span class="dot"></span><b>${below}</b> below</span>`:''}`;
}
function fillSelect(id, values, allLabel, cur){
  const sel=document.getElementById(id); if(!sel) return;
  sel.innerHTML=`<option value="__ALL__">${esc(allLabel)}</option>`+values.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
  sel.value=cur;
}
function renderControls(){
  fillSelect('seg-platform', S.options.platformType, 'All platforms', S.filters.platformType);
  fillSelect('seg-issue', S.options.issueType, 'All issue types', S.filters.issueType);
  fillSelect('seg-subtype', S.options.issueSubType, 'All sub-types', S.filters.issueSubType);
}
function fieldRowHtml(ch, f, headers, mapping){
  const opts=['<option value="">— Not mapped —</option>'].concat(headers.map(h=>{
    const selected=mapping[f.key]===h?' selected':'';
    return `<option value="${esc(h)}"${selected}>${esc(h)}</option>`;
  }));
  return `<li class="map-row ${esc(f.status)}">
    <label class="map-label" for="map-${esc(ch)}-${esc(f.key)}">${esc(f.label)}${f.required?' <span class="req" title="Required">*</span>':''}</label>
    <select class="map-select" id="map-${esc(ch)}-${esc(f.key)}" data-ch="${esc(ch)}" data-key="${esc(f.key)}">${opts.join('')}</select>
  </li>`;
}
function loadedMapChannels(){
  return GROUP_ORDER.filter(ch => S.mappings[ch] && S.raw[ch]);
}
function ensureMapChannel(){
  const loaded=loadedMapChannels();
  if(!loaded.length){ S.mapChannel=''; return; }
  if(!loaded.includes(S.mapChannel)) S.mapChannel=loaded[0];
}
function renderMappingView(){
  const sel=document.getElementById('map-channel');
  const grid=document.getElementById('map-grid');
  if(!sel||!grid) return;
  ensureMapChannel();
  const loaded=loadedMapChannels();
  if(!loaded.length){
    sel.innerHTML='<option value="">No data loaded</option>';
    sel.disabled=true;
    grid.innerHTML=`<div class="map-empty"><h2>No exports loaded</h2>
      <p>Upload Cases, Surveys, Calls, or Chats — then choose the data set here to review and edit column mapping.</p></div>`;
    return;
  }
  sel.disabled=false;
  sel.innerHTML=loaded.map(ch=>{
    const label=ch==='survey'?'Voice of Customer':CH[ch].label;
    return `<option value="${esc(ch)}"${ch===S.mapChannel?' selected':''}>${esc(label)}</option>`;
  }).join('');
  const ch=S.mapChannel;
  const m=S.mappings[ch];
  if(!m){ grid.innerHTML=''; return; }
  const headers=(S.raw[ch] && S.raw[ch].headers) || [];
  const mapping=S.map[ch] || m.mapping || {};
  const cls=m.requiredOk && !(m.unrecognizedCount||0) ? 'ok' : 'warn';
  const miss=m.missingRequired.length?`Missing required: ${m.missingRequired.join(', ')}. `:'';
  const unrec=(m.unrecognizedCount||0)
    ? `<div class="map-unrec"><div class="map-unrec-title">Unrecognized columns (${m.unrecognizedCount}) — pick them in a field above to map</div>
        <ul class="map-list">${m.unrecognizedHeaders.map(h=>`<li class="map-row unrecognized"><span class="map-header">${esc(h)}</span></li>`).join('')}</ul></div>`
    : '';
  const fields=(m.fields||[]).map(f=>fieldRowHtml(ch, f, headers, mapping)).join('');
  let transformNote='';
  if(ch==='survey' && S.surveyTransform){
    const t=S.surveyTransform;
    transformNote=`<div class="map-unrec"><div class="map-unrec-title">Case ID + question transform</div>
      <p style="margin:0 0 6px;font-size:11.5px;color:var(--muted);line-height:1.4;">
        Grouped by <b>${esc(t.caseColumn||'Case ID')}</b>.
        Each row’s ${t.metricColumn?`metric (<b>${esc(t.metricColumn)}</b>) / `:''}question${t.questionColumn?` (<b>${esc(t.questionColumn)}</b>)`:''}
        maps its response value (<b>${esc(t.valueColumn||'Response Value')}</b>) into CES / NPS / CSAT / Agent Knowledge.
        ${t.sourceRows.toLocaleString()} question rows → ${t.responseRows.toLocaleString()} cases
        (${t.mappedQuestionRows.toLocaleString()} scored question rows).
      </p></div>`;
  }
  grid.innerHTML=`<div class="map-card ${cls}" data-ch="${esc(ch)}">
    <div class="map-card-head"><h4>${esc(ch==='survey'?'Voice of Customer':CH[ch].label)} mapping</h4>
      <button type="button" class="map-reset" data-ch="${esc(ch)}">Reset to auto</button></div>
    <p>${miss}${m.optionalMapped}/${m.optionalTotal} optional fields mapped (${m.mapped}/${m.total} total)${(m.unrecognizedCount||0)?` · ${m.unrecognizedCount} unrecognized`:''}. Change a dropdown to remap.</p>
    <ul class="map-list">${fields}</ul>${transformNote}${unrec}</div>`;
}
function switchView(name){
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('on', x.dataset.view===name));
  ['board','mapping','catalog'].forEach(v=>{
    const el=document.getElementById('view-'+v); if(el) el.hidden=(v!==name);
  });
  if(name==='mapping') renderMappingView();
  if(name==='catalog') renderCatalog();
}

function pngFor(kpi){
  const ek=effectiveKpi(kpi), view=viewFor(kpi), type=S.types[kpi.id];
  KC.exportPNG(ek, view, type, {
    delta:delta(kpi,view), status:statusOf(kpi,view), opts:donutOpts(kpi,view),
    sub: DEF[kpi.id]||kpi.unit,
    footer:`${filterLabel()} · ${CH[kpi.channel].source} · ${period(view)} · ${grainLabel()}`,
  }, kpi.id+'.png');
}
function grainLabel(){ const g=KPI.GRAINS.find(x=>x.key===S.grain); return g?g.label:S.grain; }

/* ---------- wiring ---------- */
function wire(){
  document.getElementById('btn-sample').onclick=loadSample;
  const clear=document.getElementById('btn-clear'); if(clear) clear.onclick=clearData;
  const mapChannel=document.getElementById('map-channel');
  if(mapChannel) mapChannel.onchange=e=>{ S.mapChannel=e.target.value; renderMappingView(); };
  const mapGrid=document.getElementById('map-grid');
  if(mapGrid){
    mapGrid.addEventListener('change', e=>{
      const sel=e.target.closest('select.map-select'); if(!sel) return;
      updateFieldMapping(sel.dataset.ch, sel.dataset.key, sel.value);
    });
    mapGrid.addEventListener('click', e=>{
      const btn=e.target.closest('button.map-reset'); if(!btn) return;
      resetChannelMapping(btn.dataset.ch);
    });
  }
  [['f-cases','cases'],['f-surveys','survey'],['f-calls','calls'],['f-chats','chats']].forEach(([id,ch])=>{
    const el=document.getElementById(id); if(el) el.onchange=e=>{ if(e.target.files[0]) loadFile(ch, e.target.files[0]); };
  });
  const ws=document.getElementById('welcome-sample'); if(ws) ws.onclick=loadSample;
  const fw=document.getElementById('f-cases-welcome'); if(fw) fw.onchange=e=>{ if(e.target.files[0]) loadFile('cases', e.target.files[0]); };

  document.querySelectorAll('#grain-seg button').forEach(b=>b.onclick=()=>{
    document.querySelectorAll('#grain-seg button').forEach(x=>x.classList.toggle('on',x===b));
    S.grain=b.dataset.g; setBusy(true); recomputeAsync().finally(()=>setBusy(false));
  });
  [['seg-platform','platformType'],['seg-issue','issueType'],['seg-subtype','issueSubType']].forEach(([id,key])=>{
    const el=document.getElementById(id); if(!el) return;
    el.onchange=e=>{ S.filters[key]=e.target.value; setBusy(true); recomputeAsync().finally(()=>setBusy(false)); };
  });
  const search=document.getElementById('metric-search');
  if(search){ let t=null; search.oninput=()=>{ clearTimeout(t); t=setTimeout(()=>{ S.search=search.value; renderBoard(); }, 120); }; }

  document.getElementById('gtype').addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b) return;
    document.querySelectorAll('#gtype button').forEach(x=>x.classList.toggle('on',x===b));
    KPI.KPIS.forEach(k=>S.types[k.id]=b.dataset.t); renderBoard();
  });
  document.getElementById('board').addEventListener('click',e=>{
    const tb=e.target.closest('.ctype button');
    if(tb){ const tile=e.target.closest('.tile'); S.types[tile.dataset.id]=tb.dataset.t; rerenderTile(tile); return; }
    const png=e.target.closest('.pngbtn');
    if(png){ pngFor(KPI.KPI_BY_ID(e.target.closest('.tile').dataset.id)); }
  });
  document.getElementById('board').addEventListener('change',e=>{
    const inp=e.target.closest('input.tgt-input'); if(!inp) return;
    applyTargetInput(inp);
  });
  document.getElementById('board').addEventListener('keydown',e=>{
    const inp=e.target.closest('input.tgt-input'); if(!inp) return;
    if(e.key==='Enter'){ e.preventDefault(); inp.blur(); }
  });
  const catBody=document.getElementById('cat-body');
  if(catBody){
    catBody.addEventListener('change',e=>{
      const inp=e.target.closest('input.cat-tgt'); if(!inp) return;
      applyTargetInput(inp);
    });
    catBody.addEventListener('keydown',e=>{
      const inp=e.target.closest('input.cat-tgt'); if(!inp) return;
      if(e.key==='Enter'){ e.preventDefault(); inp.blur(); }
    });
  }
  document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>switchView(t.dataset.view));
  const tt=document.getElementById('tt');
  document.addEventListener('mousemove',e=>{
    const h=e.target.closest('.hit');
    if(h){ tt.innerHTML=`${esc(h.dataset.l)} · <b>${esc(h.dataset.v)}</b>`; tt.style.left=e.clientX+'px'; tt.style.top=e.clientY+'px'; tt.style.opacity='1'; }
    else tt.style.opacity='0';
  });
}
function setStatus(msg,err){ const el=document.getElementById('load-status'); if(el){ el.textContent=msg; el.className='load-status'+(err?' err':''); } }
function setBusy(on){ const el=document.getElementById('busy'); if(el) el.classList.toggle('on', !!on); }

/* ---------- catalog ---------- */
function applyTargetInput(inp){
  const id=inp.dataset.id;
  if(!setKpiTarget(id, inp.value)){
    const kpi=KPI.KPI_BY_ID(id);
    inp.value=formatTargetDisplay(kpi, effectiveTarget(kpi));
    return;
  }
  const kpi=KPI.KPI_BY_ID(id);
  inp.value=formatTargetDisplay(kpi, effectiveTarget(kpi));
  refreshTile(id);
  renderSummary();
  renderCatalog();
  setStatus(`Target updated for ${kpi.label}.`);
}

function renderCatalog(){
  const body=document.getElementById('cat-body'); if(!body) return;
  const cnt=document.getElementById('cat-count');
  if(cnt) cnt.textContent=`${BOARD_IDS.length} board metrics · ${KPI.KPIS.length} in catalog`;
  const outFmt={int:'Number',pct:'Percentage',hms:'Time (hh:mm:ss)',hours:'Hours',days:'Days',decimal:'Count',nps:'Score'};
  body.innerHTML=KPI.KPIS.map(k=>{
    const t=effectiveTarget(k);
    const tgtVal=formatTargetDisplay(k, t);
    const custom=Object.prototype.hasOwnProperty.call(S.targets, k.id);
    return `<tr>
    <td><b>${esc(k.label)}</b></td><td><span class="chip ${k.channel}">${k.channel==='survey'?'Voice of Customer':CH[k.channel].label}</span></td>
    <td class="def">${esc(DEF[k.id]||'')}</td><td class="unit">${esc(CH[k.channel].source)}</td>
    <td class="unit">D/W/M/Q/Y</td><td class="unit">${outFmt[k.format]||''}</td>
    <td class="unit"><input class="cat-tgt" type="text" inputmode="decimal" data-id="${esc(k.id)}" value="${esc(tgtVal)}" placeholder="${esc(targetPlaceholder(k))}" aria-label="Target for ${esc(k.label)}" title="${custom?'Custom target — clear to remove':'Set target — clear to remove'}"/></td></tr>`;
  }).join('');
}

function init(){ loadTargets(); wire(); renderCatalog(); renderChannelBar(); renderMappingView(); recompute(); }
if(typeof window!=='undefined'){
  window.APP={S,recompute,loadSample,clearData,switchView,updateFieldMapping,resetChannelMapping,setKpiTarget,effectiveTarget};
  window.addEventListener('DOMContentLoaded', init);
}
