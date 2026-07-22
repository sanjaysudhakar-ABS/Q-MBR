'use strict';
/* ============================================================================
   app.js — Support KPI board controller.

   Loads raw Cases / Surveys / Calls / Chats exports (CSV or XLSX), computes
   all metrics with the kpi.js engine at the selected grain, and renders one
   interactive tile per metric: switchable chart type (bar/line/area/donut),
   hover values, target status, and a per-metric deck-ready PNG export.
   Channels with no data show an "upload export" empty state.
============================================================================ */
const KPI = window.KPI, KC = window.KPICharts;

/* channel → upload metadata (source names match the requirements sheet) */
const CH = {
  calls:  { label:'Calls',  source:'Zoom',        upload:'Zoom Calls export' },
  chats:  { label:'Chats',  source:'Zoom',        upload:'Zoom Chats export' },
  cases:  { label:'Cases',  source:'Salesforce',  upload:'Salesforce Cases export' },
  survey: { label:'Voice of Customer', source:'SurveyMonkey', upload:'SurveyMonkey export' },
};
const GROUP_ORDER = ['calls','chats','cases','survey'];

/* one-line definitions for the catalog (mapped from Reporting_Requirements.xlsx) */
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
  survey_ces:'% who found it easy to resolve their issue.', survey_csat:'Positive surveys ÷ total.',
  survey_nps:'(Promoters − Detractors) ÷ responses.',
};
/* metric-appropriate default chart type */
function defaultType(kpi){
  if(kpi.format==='nps') return 'donut';
  if(kpi.format==='pct') return 'line';
  if(kpi.format==='hms'||kpi.format==='hours'||kpi.format==='days') return 'area';
  return 'bar';
}

const S = {
  rows:{ calls:[], chats:[], cases:[], survey:[] },
  grain:'monthly', segVal:'__ALL__',
  types:{},                 // kpi.id → chart type
  views:{},                 // kpi.id → computed view (full trend, from computeKpi)
  win:{},                   // channel → {s,e} slice of the trend to display
  segments:[],
};
/* how many recent periods to show per grain */
const WINDOW = { daily:30, weekly:16, monthly:12, quarterly:8, annual:5 };
/* replicate kpi.js grain bucketing so we can window the trend consistently */
function grainKey(grain, d){
  const y=d.getFullYear();
  if(grain==='daily')   return d.toISOString().slice(0,10);
  if(grain==='weekly'){ const dt=new Date(d); const day=(dt.getDay()+6)%7; dt.setDate(dt.getDate()-day); return dt.toISOString().slice(0,10); }
  if(grain==='monthly') return y+'-'+String(d.getMonth()+1).padStart(2,'0');
  if(grain==='quarterly') return y+'-Q'+(Math.floor(d.getMonth()/3)+1);
  if(grain==='annual')  return String(y);
  return y+'-'+String(d.getMonth()+1).padStart(2,'0');
}
KPI.KPIS.forEach(k=>{ S.types[k.id]=defaultType(k); });

/* ---------- data loading ---------- */
function parseTabular(file){
  const n=file.name.toLowerCase();
  if(n.endsWith('.csv')) return new Promise((res,rej)=>Papa.parse(file,{header:true,skipEmptyLines:true,complete:r=>res(r.data),error:rej}));
  return new Promise((res,rej)=>{ const r=new FileReader();
    r.onload=()=>{ try{ const wb=XLSX.read(r.result,{type:'array',cellDates:true}); res(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''})); }catch(e){ rej(e); } };
    r.onerror=rej; r.readAsArrayBuffer(file); });
}
function ingest(channel, rawRows){
  const clean=rawRows.filter(r=>Object.values(r).some(v=>String(v).trim()!==''));
  if(!clean.length){ return 0; }
  const map=KPI.guessMapping(channel, Object.keys(clean[0]));
  S.rows[channel]=KPI.normalizeRows(channel, clean, map);
  return S.rows[channel].length;
}
async function loadFile(channel, file){
  try{
    const n=ingest(channel, await parseTabular(file));
    setStatus(`${CH[channel].label}: ${n.toLocaleString()} rows loaded.`);
    recompute();
  }catch(e){ setStatus(`Could not read ${CH[channel].label} file: ${e.message}`, true); }
}
function loadSample(){
  if(typeof SAMPLE==='undefined'){ setStatus('No sample data bundled.', true); return; }
  const cr=Papa.parse(SAMPLE.cases,{header:true,skipEmptyLines:true}).data;
  const sr=Papa.parse(SAMPLE.surveys,{header:true,skipEmptyLines:true}).data;
  ingest('cases', cr); ingest('survey', sr);
  S.rows.calls=[]; S.rows.chats=[];   // no Zoom sample — those tiles stay empty
  setStatus(`Sample loaded: ${S.rows.cases.length.toLocaleString()} cases, ${S.rows.survey.length.toLocaleString()} surveys. Upload Zoom exports for Calls & Chats.`);
  recompute();
}

/* ---------- compute ---------- */
function segRows(channel){ const rows=S.rows[channel]; return S.segVal==='__ALL__'?rows:rows.filter(r=>r.platformType===S.segVal); }
function npsBands(rows){
  const scored=rows.filter(r=>r.responded===true && r.nps!=null);
  return { promoters:scored.filter(r=>r.nps>=9).length, passives:scored.filter(r=>r.nps>=7&&r.nps<=8).length,
    detractors:scored.filter(r=>r.nps<=6).length, responses:scored.length };
}
function recompute(){
  buildSegments();
  S.views={}; S.win={};
  KPI.KPIS.forEach(kpi=>{ S.views[kpi.id]=KPI.computeKpi(kpi, segRows(kpi.channel), S.grain); });
  GROUP_ORDER.forEach(ch=>{ S.win[ch]=windowFor(ch); });
  renderBoard(); renderControls();
}
/* window a channel's trend: drop a partial trailing period, keep the last N.
   The returned {s,e} indices align with computeKpi's sorted-key trend arrays. */
function windowFor(channel){
  const cnt={};
  segRows(channel).forEach(r=>{ if(r.time){ const k=grainKey(S.grain,r.time); cnt[k]=(cnt[k]||0)+1; } });
  const keys=Object.keys(cnt).sort();
  if(!keys.length) return {s:0,e:0};
  let e=keys.length;
  if(e>=2 && cnt[keys[e-1]] < 0.4*cnt[keys[e-2]]) e-=1;   // drop partial trailing period
  const N=WINDOW[S.grain]||12;
  return { s:Math.max(0,e-N), e };
}
/* windowed view: trend sliced to the display window, headline = latest period */
function viewFor(kpi){
  const v=S.views[kpi.id];
  if(!v || !v.trend) return v;
  const w=S.win[kpi.channel] || {s:0, e:v.trend.labels.length};
  const labels=v.trend.labels.slice(w.s,w.e), values=v.trend.values.slice(w.s,w.e);
  let headline=null; for(let i=values.length-1;i>=0;i--){ if(values[i]!=null){ headline=values[i]; break; } }
  return { id:v.id, headline, grain:v.trend.grain, breakdowns:v.breakdowns, trend:{grain:v.trend.grain, labels, values} };
}
function buildSegments(){
  const counts={};
  Object.values(S.rows).forEach(list=>list.forEach(r=>{ const v=r.platformType||'(unspecified)'; counts[v]=(counts[v]||0)+1; }));
  S.segments=Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(e=>e[0]);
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
  if(kpi.target==null || view.headline==null) return {cls:'none', txt:'No target'};
  const meets=kpi.higherBetter ? view.headline>=kpi.target : view.headline<=kpi.target;
  const near =kpi.higherBetter ? view.headline>=kpi.target*0.97 : view.headline<=kpi.target*1.05;
  return meets?{cls:'good',txt:'On target'}:near?{cls:'watch',txt:'Watch'}:{cls:'below',txt:'Below target'};
}
function donutOpts(kpi, view){
  if(kpi.format==='int'){ const dim=S.segVal==='__ALL__'?'platformType':'issueType';
    return { comp: view.breakdowns ? view.breakdowns[dim] : null }; }
  if(kpi.format==='nps') return { bands: npsBands(segRows('survey')) };
  return {};
}
function period(view){ const l=view.trend?view.trend.labels:[]; return l.length?`${l[0]} – ${l[l.length-1]}`:'—'; }

/* ---------- board ---------- */
const TYPES=[['bar','Bar'],['line','Line'],['area','Area'],['donut','Donut']];
const ICON={
 bar:'<svg viewBox="0 0 12 12"><rect x="0" y="6" width="2.5" height="6" fill="currentColor"/><rect x="4.7" y="3" width="2.5" height="9" fill="currentColor"/><rect x="9.4" y="1" width="2.5" height="11" fill="currentColor"/></svg>',
 line:'<svg viewBox="0 0 12 12"><polyline points="0,9 4,5 7,7 12,1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
 area:'<svg viewBox="0 0 12 12"><polygon points="0,12 0,9 4,5 7,7 12,1 12,12" fill="currentColor" opacity="0.85"/></svg>',
 donut:'<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="2.6" stroke-dasharray="14 8"/></svg>'};
function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function tileHTML(kpi){
  const view=viewFor(kpi), type=S.types[kpi.id];
  const d=delta(kpi,view), st=statusOf(kpi,view);
  const val = view.headline==null ? '—' : KPI.formatValue(kpi, view.headline);
  const types=TYPES.map(([t,l])=>`<button data-t="${t}" class="${type===t?'on':''}" title="${l} chart" aria-label="${l} chart">${ICON[t]}</button>`).join('');
  return `<div class="tile" data-id="${kpi.id}">
    <div class="thead"><div><div class="tname">${esc(kpi.label)}</div><div class="tdef">${esc(DEF[kpi.id]||kpi.unit||'')}</div></div>
      <div class="tval">${esc(val)}<small class="${d.cls}">${d.txt}</small></div></div>
    <div class="chart">${KC.chartSVG(kpi, view, type, 320, 150, donutOpts(kpi,view))}</div>
    <div class="tfoot"><div class="ctype">${types}</div>
      <div class="tright"><span class="status ${st.cls}"><span class="sd"></span>${st.txt}</span>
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
    root.innerHTML=`<div class="welcome">Load the sample, or upload your Cases, Surveys, Calls &amp; Chats exports to build the board.</div>`;
    return;
  }
  root.innerHTML='';
  GROUP_ORDER.forEach(ch=>{
    const kpis=KPI.KPIS_BY_CHANNEL(ch).filter(k=>k.id!=='cases_return_rate'); // folded into cases_reopened
    const grid=document.createElement('div'); grid.className='grid';
    grid.innerHTML=kpis.map(k=>hasData(ch)?tileHTML(k):emptyTileHTML(k)).join('');
    const sec=document.createElement('div');
    sec.innerHTML=`<div class="sec"><h2>${ch==='survey'?'Voice of Customer':CH[ch].label}</h2>
      <span class="cnt">${kpis.length} metrics</span><span class="rule"></span>
      <span class="src">${esc(CH[ch].source)}${hasData(ch)?'':' · no data'}</span></div>`;
    sec.appendChild(grid); root.appendChild(sec);
  });
}
function rerenderTile(tile){
  const kpi=KPI.KPI_BY_ID(tile.dataset.id), view=viewFor(kpi), type=S.types[kpi.id];
  tile.querySelector('.chart').innerHTML=KC.chartSVG(kpi, view, type, 320, 150, donutOpts(kpi,view));
  tile.querySelectorAll('.ctype button').forEach(b=>b.classList.toggle('on', b.dataset.t===type));
}

/* ---------- controls ---------- */
function renderControls(){
  const sel=document.getElementById('seg-select'); if(!sel) return;
  const cur=S.segVal;
  sel.innerHTML=`<option value="__ALL__">All platforms</option>`+S.segments.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
  sel.value=cur;
}
function pngFor(kpi){
  const view=viewFor(kpi), type=S.types[kpi.id];
  const segLabel=S.segVal==='__ALL__'?'All platforms':S.segVal;
  KC.exportPNG(kpi, view, type, {
    delta:delta(kpi,view), status:statusOf(kpi,view), opts:donutOpts(kpi,view),
    sub: DEF[kpi.id]||kpi.unit,
    footer:`${segLabel} · ${CH[kpi.channel].source} · ${period(view)} · ${grainLabel()}`,
  }, kpi.id+'.png');
}
function grainLabel(){ const g=KPI.GRAINS.find(x=>x.key===S.grain); return g?g.label:S.grain; }

/* ---------- wiring ---------- */
function wire(){
  document.getElementById('btn-sample').onclick=loadSample;
  [['f-cases','cases'],['f-surveys','survey'],['f-calls','calls'],['f-chats','chats']].forEach(([id,ch])=>{
    const el=document.getElementById(id); if(el) el.onchange=e=>{ if(e.target.files[0]) loadFile(ch, e.target.files[0]); };
  });
  document.querySelectorAll('#grain-seg button').forEach(b=>b.onclick=()=>{
    document.querySelectorAll('#grain-seg button').forEach(x=>x.classList.toggle('on',x===b));
    S.grain=b.dataset.g; recompute();
  });
  const seg=document.getElementById('seg-select'); if(seg) seg.onchange=e=>{ S.segVal=e.target.value; recompute(); };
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
  // tabs
  document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
    document.querySelectorAll('.tab').forEach(x=>x.classList.remove('on')); t.classList.add('on');
    ['board','catalog'].forEach(v=>document.getElementById('view-'+v).hidden=(v!==t.dataset.view));
  });
  // tooltip
  const tt=document.getElementById('tt');
  document.addEventListener('mousemove',e=>{
    const h=e.target.closest('.hit');
    if(h){ tt.innerHTML=`${esc(h.dataset.l)} · <b>${esc(h.dataset.v)}</b>`; tt.style.left=e.clientX+'px'; tt.style.top=e.clientY+'px'; tt.style.opacity='1'; }
    else tt.style.opacity='0';
  });
}
function setStatus(msg,err){ const el=document.getElementById('load-status'); if(el){ el.textContent=msg; el.className='load-status'+(err?' err':''); } }

/* ---------- catalog ---------- */
function renderCatalog(){
  const body=document.getElementById('cat-body'); if(!body) return;
  const cnt=document.getElementById('cat-count'); if(cnt) cnt.textContent=KPI.KPIS.length+' metrics';
  const outFmt={int:'Number',pct:'Percentage',hms:'Time (hh:mm:ss)',hours:'Hours',days:'Days',decimal:'Count',nps:'Score'};
  body.innerHTML=KPI.KPIS.map(k=>`<tr>
    <td><b>${esc(k.label)}</b></td><td><span class="chip ${k.channel}">${k.channel==='survey'?'Voice of Customer':CH[k.channel].label}</span></td>
    <td class="def">${esc(DEF[k.id]||'')}</td><td class="unit">${esc(CH[k.channel].source)}</td>
    <td class="unit">D/W/M/Q/Y</td><td class="unit">${outFmt[k.format]||''}</td></tr>`).join('');
}

/* ---------- init ---------- */
function init(){ wire(); renderCatalog(); recompute(); }
if(typeof window!=='undefined'){
  window.APP={S,recompute,loadSample};
  window.addEventListener('DOMContentLoaded', init);
}
