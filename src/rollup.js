/* ============================================================================
   rollup.js — turns raw exports into the compact monthly KPI series a
   board slide needs. Sits on top of kpi.js (uses its normalizeRows).

   Output shape (per segment):
     { months:[{key,label}...],
       series:{ volume:[...], fdr:[...], resHours:[...], nps:[...] },
       prior: { volume:[...], fdr:[...], resHours:[...], nps:[...] } | null,
       npsBands:{ promoters, passives, detractors, responses, nps },
       segments:[...available segment values...] }
============================================================================ */
(function (root) {
'use strict';
const KPI = (typeof require!=='undefined') ? require('./kpi.js') : root.KPI;

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function monthKey(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'); }
function monthLabel(key){ const p=key.split('-'); return MONTHS_SHORT[p[1]-1]+" '"+String(p[0]).slice(2); }
function addMonths(key,n){ let [y,m]=key.split('-').map(Number); let idx=(y*12+(m-1))+n; return Math.floor(idx/12)+'-'+String((idx%12)+1).padStart(2,'0'); }

/* mean / rate helpers over normalized case rows */
function avg(a){ return a.length? a.reduce((x,y)=>x+y,0)/a.length : null; }

/* Build the 4 board KPIs from case rows + survey rows for a given segment filter.
   segDim: which dimension to segment on (e.g. 'platformType'); segVal: value or '__ALL__'. */
function buildBoardData(caseRows, surveyRows, opts){
  opts = opts || {};
  const segDim = opts.segDim || 'platformType';
  const segVal = opts.segVal || '__ALL__';
  const windowMonths = opts.windowMonths || 12;

  const inSeg = r => segVal==='__ALL__' || r[segDim]===segVal;
  const cases = caseRows.filter(inSeg);
  const surveys = surveyRows.filter(inSeg);

  // available segment values (for the dropdown), ranked by case volume
  const segCounts = {};
  caseRows.forEach(r=>{ const v=r[segDim]||'(unspecified)'; segCounts[v]=(segCounts[v]||0)+1; });
  const segments = Object.entries(segCounts).sort((a,b)=>b[1]-a[1]).map(e=>e[0]);

  // month span across the case data
  const dated = cases.filter(r=>r.time);
  if (!dated.length) return { months:[], series:{volume:[],fdr:[],resHours:[],nps:[]}, prior:null,
                              npsBands:emptyBands(), segments, segDim, segVal };
  const times = dated.map(r=>r.time).sort((a,b)=>a-b);
  let lastKey = monthKey(times[times.length-1]);
  const firstKey = monthKey(times[0]);
  // drop a trailing partial month: if the latest month has far fewer rows than the prior one, step back
  const cntOf = k => cases.filter(r=>r.time && monthKey(r.time)===k).length;
  const prevKey = addMonths(lastKey,-1);
  if (cntOf(prevKey) > 0 && cntOf(lastKey) < 0.4*cntOf(prevKey)) lastKey = prevKey;

  // the display window: last N months up to lastKey
  const monthKeys = [];
  for (let i=windowMonths-1; i>=0; i--) monthKeys.push(addMonths(lastKey, -i));
  const months = monthKeys.map(k=>({key:k, label:monthLabel(k)}));

  // bucket cases by month
  const byMonth = {};
  cases.forEach(r=>{ if(!r.time) return; const k=monthKey(r.time); (byMonth[k]=byMonth[k]||[]).push(r); });
  // bucket surveys by month
  const survByMonth = {};
  surveys.forEach(r=>{ if(!r.time) return; const k=monthKey(r.time); (survByMonth[k]=survByMonth[k]||[]).push(r); });

  const kVolume = mk => (byMonth[mk]||[]).length;
  const kFdr = mk => { const rs=(byMonth[mk]||[]).filter(r=>r.closed);
    return rs.length? Math.round(1000*rs.filter(r=>(r.closed-r.time)/86400000<=1).length/rs.length)/10 : null; };
  const kRes = mk => { const rs=(byMonth[mk]||[]).filter(r=>r.closed && r.closed>=r.time);
    const v=avg(rs.map(r=>(r.closed-r.time)/3600000)); return v==null?null:Math.round(v*10)/10; };  // hours
  const kNps = mk => npsOf(survByMonth[mk]||[]).nps;

  const series = {
    volume:   monthKeys.map(kVolume),
    fdr:      monthKeys.map(kFdr),
    resHours: monthKeys.map(kRes),
    nps:      monthKeys.map(kNps),
  };

  // prior-year overlay: same month one year earlier, if data exists there
  const priorKeys = monthKeys.map(k=>addMonths(k,-12));
  const hasPrior = priorKeys.some(k=> (byMonth[k]&&byMonth[k].length) );
  const prior = hasPrior ? {
    volume:   priorKeys.map(kVolume),
    fdr:      priorKeys.map(kFdr),
    resHours: priorKeys.map(kRes),
    nps:      priorKeys.map(kNps),
  } : null;

  // NPS bands over the whole window (for the gauge + donut) — latest 12 months in seg
  const windowSurveys = [];
  monthKeys.forEach(k=>{ (survByMonth[k]||[]).forEach(r=>windowSurveys.push(r)); });
  const npsBands = npsOf(windowSurveys);

  return { months, series, prior, npsBands, segments, segDim, segVal, span:{firstKey,lastKey} };
}

function npsOf(surveyRows){
  const scored = surveyRows.filter(r=>r.responded===true && r.nps!=null);
  const responses = scored.length;
  if (!responses) return emptyBands();
  const promoters = scored.filter(r=>r.nps>=9).length;
  const passives  = scored.filter(r=>r.nps>=7 && r.nps<=8).length;
  const detractors= scored.filter(r=>r.nps<=6).length;
  const nps = Math.round(100*(promoters-detractors)/responses);
  return { promoters, passives, detractors, responses, nps,
    promoterPct: Math.round(100*promoters/responses),
    passivePct:  Math.round(100*passives/responses),
    detractorPct:Math.round(100*detractors/responses) };
}
function emptyBands(){ return {promoters:0,passives:0,detractors:0,responses:0,nps:null,promoterPct:0,passivePct:0,detractorPct:0}; }

const API = { buildBoardData, npsOf, monthLabel };
root.ROLLUP = API;
if (typeof module!=='undefined' && module.exports) module.exports = API;

})(typeof window!=='undefined' ? window : globalThis);
