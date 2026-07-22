'use strict';
/* Board-slide app controller. Reuses window.KPI + window.ROLLUP.
   Renders the composed slide as a live DOM node (so PNG/SVG/copy all come from one source),
   with Chart.js panels, editable data table, targets, YoY, segment, and decision bar. */

const S = {
  cases:null, surveys:null,          // normalized rows
  segDim:'platformType', segVal:'__ALL__',
  yoy:true, showTargets:true,
  targets:{ volume:4700, fdr:60, resHours:12 },
  title:'Support KPI Trends', segLabel:'All Tiers',
  decision:{
    well:'First day resolution improved this period\nVolume growth absorbed without added headcount',
    watch:'Ticket volume trending up year over year\nStaffing holding through the quarter',
    ask:'Approve knowledge-base investment to hold resolution time under target.',
  },
  board:null, charts:{},
};

const PAL = { ink:'#0E3B3B', teal:'#12b3a6', bar:'#0E6E68', barHi:'#2DE0C8', prior:'#9DB8B6',
  target:'#8A9A9A', text:'#23403F', muted:'#6E8683', slideBg:'#F1EFE9', mint:'#2DE0C8', ask:'#F6C6AE' };

function esc(s){ return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtVol(v){ return v==null?'—':Math.round(v).toLocaleString(); }
function fmtPct(v){ return v==null?'—':v+'%'; }
function fmtHrs(v){ return v==null?'—':v+' hrs'; }

/* ---------- data load ---------- */
async function loadFile(kind, file){
  const rows = await parseTabular(file);
  const clean = rows.filter(r=>Object.values(r).some(v=>String(v).trim()!==''));
  const ch = kind==='cases'?'cases':'survey';
  const norm = KPI.normalizeRows(ch, clean, KPI.guessMapping(ch, Object.keys(clean[0])));
  if (kind==='cases') S.cases = norm; else S.surveys = norm;
  document.getElementById('load-status').textContent =
    `${kind==='cases'?'Cases':'Surveys'}: ${clean.length.toLocaleString()} rows loaded.`;
  refreshBoard();
}
function loadSample(){
  const cr = Papa.parse(SAMPLE.cases,{header:true,skipEmptyLines:true}).data.filter(r=>Object.values(r).some(v=>String(v).trim()!==''));
  const sr = Papa.parse(SAMPLE.surveys,{header:true,skipEmptyLines:true}).data.filter(r=>Object.values(r).some(v=>String(v).trim()!==''));
  S.cases = KPI.normalizeRows('cases', cr, KPI.guessMapping('cases', Object.keys(cr[0])));
  S.surveys = KPI.normalizeRows('survey', sr, KPI.guessMapping('survey', Object.keys(sr[0])));
  document.getElementById('load-status').textContent = `Sample loaded: ${cr.length.toLocaleString()} cases, ${sr.length.toLocaleString()} surveys.`;
  refreshBoard();
}
function parseTabular(file){
  const n=file.name.toLowerCase();
  if(n.endsWith('.csv')) return new Promise((res,rej)=>Papa.parse(file,{header:true,skipEmptyLines:true,complete:r=>res(r.data),error:rej}));
  return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>{try{const wb=XLSX.read(r.result,{type:'array',cellDates:true});res(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''}));}catch(e){rej(e);}};r.onerror=rej;r.readAsArrayBuffer(file);});
}

/* ---------- recompute + render ---------- */
function refreshBoard(){
  if(!S.cases){ return; }
  S.board = ROLLUP.buildBoardData(S.cases, S.surveys||[], {segDim:S.segDim, segVal:S.segVal, windowMonths:12});
  buildSegmentOptions();
  renderControls();
  renderSlide();
}

function buildSegmentOptions(){
  const sel = document.getElementById('seg-select');
  if(!sel) return;
  const cur = S.segVal;
  const segs = (S.board && S.board.segments) || [];
  sel.innerHTML = `<option value="__ALL__">All Tiers</option>` +
    segs.map(s=>`<option value="${esc(s)}">${esc(s)}</option>`).join('');
  sel.value = cur;
}

/* ---------- the slide (single DOM source for view + PNG + copy) ---------- */
function renderSlide(){
  const b = S.board;
  const el = document.getElementById('slide');
  const months = b.months.map(m=>m.label);
  const segLabel = S.segVal==='__ALL__' ? 'All Tiers' : S.segVal;
  const nb = b.npsBands;

  const panelDelta = (arr)=>{ const v=arr.filter(x=>x!=null); if(v.length<2||v[v.length-2]===0) return '';
    const d=Math.round((v[v.length-1]-v[v.length-2])/Math.abs(v[v.length-2])*1000)/10;
    return `<span class="delta ${d>=0?'up':'down'}">${d>=0?'▲':'▼'} ${Math.abs(d)}% vs prior month</span>`; };

  el.innerHTML = `
    <div class="s-head">
      <h1>${esc(S.title)} <span class="seg">${esc(segLabel)}</span></h1>
      <div class="s-legend"><span class="k ty"></span>This year <span class="k py"></span>Prior year</div>
    </div>
    <div class="s-grid">
      <div class="s-nps">
        <div class="np-title">Support NPS</div>
        <div class="np-sub">${nb.responses.toLocaleString()} responses</div>
        <div class="np-mid">
          <div class="np-num">${nb.nps==null?'—':nb.nps}</div><div class="np-lbl">NPS</div>
          <canvas id="c-donut" width="150" height="150"></canvas>
        </div>
        <div class="np-legend">
          <div><span class="dot" style="background:${PAL.mint}"></span>Promoters<b>${nb.promoters}</b><i>(${nb.promoterPct}%)</i></div>
          <div><span class="dot" style="background:${PAL.prior}"></span>Passives<b>${nb.passives}</b><i>(${nb.passivePct}%)</i></div>
          <div><span class="dot" style="background:${PAL.ask}"></span>Detractors<b>${nb.detractors}</b><i>(${nb.detractorPct}%)</i></div>
        </div>
      </div>
      ${panelHtml('volume','Volume '+segLabel, fmtVol(b.series.volume[b.series.volume.length-1]), panelDelta(b.series.volume), S.showTargets&&S.targets.volume!=null?('Target '+fmtVol(S.targets.volume)):'')}
      ${panelHtml('fdr','FDR % '+segLabel, fmtPct(b.series.fdr[b.series.fdr.length-1]), panelDelta(b.series.fdr), S.showTargets&&S.targets.fdr!=null?('Target '+fmtPct(S.targets.fdr)):'')}
      ${panelHtml('resHours','Resolution Time '+segLabel, fmtHrs(b.series.resHours[b.series.resHours.length-1]), panelDelta(b.series.resHours), S.showTargets&&S.targets.resHours!=null?('Target '+fmtHrs(S.targets.resHours)):'')}
    </div>
    <div class="s-decision">
      ${decBox('What went well', S.decision.well, 'well')}
      ${decBox('What we are watching', S.decision.watch, 'watch')}
      ${decBox('Asks & decisions', S.decision.ask, 'ask')}
    </div>
    <div class="s-foot"><span>Reporting period: ${months[0]} – ${months[months.length-1]}</span><span>Sectigo Confidential</span></div>
  `;
  // draw charts
  drawDonut();
  drawPanel('volume','bar');
  drawPanel('fdr','bar');
  drawPanel('resHours','line');
}
function panelHtml(key,title,last,delta,target){
  return `<div class="s-panel" data-key="${key}">
    <div class="p-head"><span class="p-title">${esc(title)}</span>${delta}</div>
    <div class="p-last">${last}</div>
    <div class="p-chart"><canvas id="c-${key}"></canvas></div>
    ${target?`<div class="p-target">${esc(target)}</div>`:''}
  </div>`;
}
function decBox(title,body,cls){
  const bullets=(body||'').split('\n').filter(Boolean).map(t=>`<li>${esc(t.replace(/^[-•]\s*/,''))}</li>`).join('');
  return `<div class="dec ${cls}"><h4>${esc(title)}</h4><ul>${bullets}</ul></div>`;
}

function destroyChart(id){ if(S.charts[id]){ S.charts[id].destroy(); delete S.charts[id]; } }

function drawDonut(){
  const nb=S.board.npsBands; const el=document.getElementById('c-donut'); if(!el) return;
  destroyChart('donut');
  S.charts.donut=new Chart(el,{type:'doughnut',
    data:{labels:['Promoters','Passives','Detractors'],datasets:[{data:[nb.promoters,nb.passives,nb.detractors],
      backgroundColor:[PAL.mint,PAL.prior,PAL.ask],borderColor:PAL.slideBg,borderWidth:2}]},
    options:{cutout:'62%',plugins:{legend:{display:false},tooltip:{enabled:false}},responsive:false,animation:false}});
}
function drawPanel(key,type){
  const b=S.board; const el=document.getElementById('c-'+key); if(!el) return;
  destroyChart(key);
  const months=b.months.map(m=>m.label);
  const vals=b.series[key].map(v=>v==null?null:v);
  const prior=b.prior?b.prior[key].map(v=>v==null?null:v):null;
  const tgt = S.showTargets ? S.targets[key] : null;
  const ds=[];
  if(type==='bar'){
    ds.push({type:'bar',label:'This year',data:vals,backgroundColor:vals.map((_,i)=>i===vals.length-1?PAL.barHi:PAL.bar),
      borderRadius:2,order:2});
  } else {
    ds.push({type:'line',label:'This year',data:vals,borderColor:PAL.bar,backgroundColor:'rgba(14,110,104,0.12)',
      borderWidth:2,pointRadius:0,fill:true,tension:0.3,order:2});
  }
  if(S.yoy && prior && prior.some(v=>v!=null)){
    ds.push({type:'line',label:'Prior year',data:prior,borderColor:PAL.prior,borderWidth:1.5,
      pointRadius:2,pointBackgroundColor:PAL.prior,fill:false,tension:0.3,order:1});
  }
  const ann = (tgt!=null)?{ // target line via a flat dataset
    type:'line',label:'Target',data:months.map(()=>tgt),borderColor:PAL.target,borderWidth:1,borderDash:[4,3],
    pointRadius:0,fill:false,order:0} : null;
  if(ann) ds.push(ann);
  S.charts[key]=new Chart(el,{data:{labels:months,datasets:ds},
    options:{responsive:true,maintainAspectRatio:false,animation:false,
      plugins:{legend:{display:false},tooltip:{enabled:true}},
      scales:{x:{ticks:{color:PAL.muted,font:{size:8},maxRotation:0,autoSkip:true,maxTicksLimit:6},grid:{display:false}},
        y:{ticks:{color:PAL.muted,font:{size:8}},grid:{color:'#E3E1DA'},beginAtZero: key!=='resHours'}}}});
}

/* ---------- controls ---------- */
function renderControls(){
  const b=S.board; if(!b) return;
  // targets
  document.getElementById('t-volume').value = S.targets.volume ?? '';
  document.getElementById('t-fdr').value = S.targets.fdr ?? '';
  document.getElementById('t-res').value = S.targets.resHours ?? '';
  document.getElementById('cb-yoy').checked = S.yoy;
  document.getElementById('cb-targets').checked = S.showTargets;
  // decision text
  document.getElementById('d-well').value = S.decision.well;
  document.getElementById('d-watch').value = S.decision.watch;
  document.getElementById('d-ask').value = S.decision.ask;
  document.getElementById('t-title').value = S.title;
  // data table
  renderDataTable();
}
function renderDataTable(){
  const b=S.board; const box=document.getElementById('data-table');
  const rows = b.months.map((m,i)=>`<tr>
    <td>${m.label}</td>
    <td>${fmtVol(b.series.volume[i])}</td>
    <td>${b.series.fdr[i]==null?'—':b.series.fdr[i]}</td>
    <td>${b.series.resHours[i]==null?'—':b.series.resHours[i]}</td>
    <td>${b.series.nps[i]==null?'—':b.series.nps[i]}</td></tr>`).join('');
  box.innerHTML = `<table><thead><tr><th>Month</th><th>Volume</th><th>FDR %</th><th>Res hrs</th><th>NPS</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function wireControls(){
  document.getElementById('seg-select').onchange = e=>{ S.segVal=e.target.value; refreshBoard(); };
  document.getElementById('cb-yoy').onchange = e=>{ S.yoy=e.target.checked; renderSlide(); };
  document.getElementById('cb-targets').onchange = e=>{ S.showTargets=e.target.checked; renderSlide(); };
  const tv=document.getElementById('t-volume'), tf=document.getElementById('t-fdr'), tr=document.getElementById('t-res');
  tv.oninput=()=>{ S.targets.volume = tv.value===''?null:parseFloat(tv.value); renderSlide(); };
  tf.oninput=()=>{ S.targets.fdr = tf.value===''?null:parseFloat(tf.value); renderSlide(); };
  tr.oninput=()=>{ S.targets.resHours = tr.value===''?null:parseFloat(tr.value); renderSlide(); };
  document.getElementById('t-title').oninput=e=>{ S.title=e.target.value; renderSlide(); };
  document.getElementById('d-well').oninput=e=>{ S.decision.well=e.target.value; renderSlide(); };
  document.getElementById('d-watch').oninput=e=>{ S.decision.watch=e.target.value; renderSlide(); };
  document.getElementById('d-ask').oninput=e=>{ S.decision.ask=e.target.value; renderSlide(); };

  document.getElementById('f-cases').onchange=e=>{ if(e.target.files[0]) loadFile('cases',e.target.files[0]); };
  document.getElementById('f-surveys').onchange=e=>{ if(e.target.files[0]) loadFile('surveys',e.target.files[0]); };
  document.getElementById('btn-sample').onclick=loadSample;

  document.getElementById('ex-png').onclick=exportPNG;
  document.getElementById('ex-pptx').onclick=exportPPTX;
  document.getElementById('ex-copy').onclick=copyPNG;
}

/* ---------- exports ---------- */
async function slideToCanvas(scale){
  // html-to-image renders the DOM slide (including Chart.js canvases) to a PNG at hi-dpi
  const node=document.getElementById('slide');
  const dataUrl = await htmlToImage.toPng(node, { pixelRatio:scale||4, backgroundColor:PAL.slideBg, cacheBust:true });
  return dataUrl;
}
async function exportPNG(){
  try{
    const url=await slideToCanvas(4);
    const a=document.createElement('a'); a.href=url; a.download='kpi-board-slide.png'; a.click();
    setStatus('PNG (4×) downloaded.');
  }catch(e){ setStatus('PNG export failed: '+e.message, true); }
}
async function copyPNG(){
  try{
    const url=await slideToCanvas(3);
    const blob=await (await fetch(url)).blob();
    await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
    setStatus('Slide image copied to clipboard.');
  }catch(e){ setStatus('Copy failed (browser clipboard restriction): '+e.message, true); }
}
async function exportPPTX(){
  try{
    const b=S.board, months=b.months.map(m=>m.label);
    const pptx=new PptxGenJS(); pptx.defineLayout({name:'W',width:13.33,height:7.5}); pptx.layout='W';
    const s=pptx.addSlide(); s.background={color:'F1EFE9'};
    const segLabel=S.segVal==='__ALL__'?'All Tiers':S.segVal;
    s.addText([{text:S.title+'  ',options:{color:'0E3B3B',bold:true,fontSize:30}},{text:segLabel,options:{color:'6E8683',fontSize:16}}],{x:0.55,y:0.35,w:12,h:0.7});
    // NPS
    const nb=b.npsBands;
    s.addText('Support NPS',{x:0.55,y:1.25,w:3.4,h:0.3,color:'23403F',bold:true,fontSize:13});
    s.addText(`${nb.responses.toLocaleString()} responses`,{x:0.55,y:1.55,w:3.4,h:0.25,color:'6E8683',fontSize:10});
    s.addText(nb.nps==null?'—':String(nb.nps),{x:0.55,y:1.95,w:1.7,h:1.0,color:'0E3B3B',bold:true,fontSize:44,align:'center'});
    s.addText('NPS',{x:0.55,y:2.95,w:1.7,h:0.25,color:'6E8683',fontSize:10,align:'center'});
    s.addChart(pptx.ChartType.doughnut,[{name:'NPS',labels:['Promoters','Passives','Detractors'],values:[nb.promoters,nb.passives,nb.detractors]}],
      {x:2.35,y:1.7,w:1.7,h:1.7,holeSize:60,showLegend:false,showValue:false,chartColors:['2DE0C8','9DB8B6','F6C6AE']});
    [['Promoters',nb.promoters,nb.promoterPct,'2DE0C8'],['Passives',nb.passives,nb.passivePct,'9DB8B6'],['Detractors',nb.detractors,nb.detractorPct,'F6C6AE']].forEach((r,i)=>{
      const y=3.5+i*0.32;
      s.addShape(pptx.ShapeType.rect,{x:0.6,y:y+0.03,w:0.14,h:0.14,fill:{color:r[3]},line:{color:r[3]}});
      s.addText(r[0],{x:0.82,y:y,w:1.5,h:0.25,color:'23403F',fontSize:10});
      s.addText(String(r[1]),{x:2.3,y:y,w:0.7,h:0.25,color:'23403F',bold:true,fontSize:10,align:'right'});
      s.addText(`(${r[2]}%)`,{x:3.05,y:y,w:0.9,h:0.25,color:'6E8683',fontSize:10});
    });
    const panels=[['volume','Volume '+segLabel,'bar',v=>Math.round(v).toLocaleString(),S.targets.volume],
                  ['fdr','FDR % '+segLabel,'bar',v=>v+'%',S.targets.fdr],
                  ['resHours','Resolution Time '+segLabel,'line',v=>v+' hrs',S.targets.resHours]];
    const px0=4.35,pw=2.9,gap=0.05,py=1.35,ph=2.55;
    panels.forEach(([key,title,type,fmt,tgt],idx)=>{
      const x=px0+idx*(pw+gap); const vals=b.series[key].map(v=>v==null?0:v); const prior=b.prior?b.prior[key].map(v=>v==null?0:v):null;
      s.addText(title,{x:x,y:py,w:pw-0.9,h:0.3,color:'23403F',bold:true,fontSize:12});
      const opts={x:x,y:py+0.35,w:pw,h:ph-0.35,barDir:'col',showLegend:false,showTitle:false,chartColors:['0E6E68'],
        catAxisLabelColor:'6E8683',catAxisLabelFontSize:7,valAxisLabelColor:'6E8683',valAxisLabelFontSize:7,
        valGridLine:{color:'E3E1DA',size:1},catGridLine:{style:'none'},showValue:false};
      if(type==='line'){opts.lineSize=2;opts.lineDataSymbol='none';}
      if(S.yoy && prior && prior.some(v=>v)){
        s.addChart([{type:(type==='bar'?pptx.ChartType.bar:pptx.ChartType.line),data:[{name:'This year',labels:months,values:vals}],options:{chartColors:['0E6E68'],barDir:'col',lineSize:2,lineDataSymbol:'none'}},
          {type:pptx.ChartType.line,data:[{name:'Prior year',labels:months,values:prior}],options:{chartColors:['9DB8B6'],lineSize:1.5,lineDataSymbol:'circle',lineDataSymbolSize:4}}],opts);
      } else {
        s.addChart(type==='bar'?pptx.ChartType.bar:pptx.ChartType.line,[{name:'This year',labels:months,values:vals}],opts);
      }
      if(S.showTargets && tgt!=null) s.addText('Target '+fmt(tgt),{x:x,y:py+ph-0.02,w:pw,h:0.22,color:'6E8683',fontSize:7.5,align:'right'});
      s.addText(fmt(b.series[key][b.series[key].length-1]??0),{x:x,y:py+0.33,w:pw-0.1,h:0.24,color:'0E3B3B',bold:true,fontSize:9,align:'right'});
    });
    const dbar=[['What went well',S.decision.well,'BFEDE6'],['What we are watching',S.decision.watch,'BBD0D2'],['Asks & decisions',S.decision.ask,'F6C6AE']];
    const by=4.35,bh=2.15,bw=4.0,bgap=0.16,bx0=0.55;
    dbar.forEach(([title,body,fill],i)=>{const x=bx0+i*(bw+bgap);
      s.addShape(pptx.ShapeType.roundRect,{x:x,y:by,w:bw,h:bh,fill:{color:fill},line:{color:fill},rectRadius:0.08});
      s.addText(title,{x:x+0.22,y:by+0.16,w:bw-0.44,h:0.3,color:'0E3B3B',bold:true,fontSize:12});
      const bl=(body||'').split('\n').filter(Boolean).map(t=>({text:t.replace(/^[-•]\s*/,''),options:{bullet:true,breakLine:true,fontSize:10,color:'23403F',paraSpaceAfter:4}}));
      s.addText(bl.length?bl:[{text:'—'}],{x:x+0.22,y:by+0.55,w:bw-0.44,h:bh-0.7,valign:'top'});
    });
    s.addText('Reporting period: '+months[0]+' – '+months[months.length-1],{x:0.55,y:6.95,w:6,h:0.3,color:'6E8683',fontSize:9});
    s.addText('Sectigo Confidential',{x:9.5,y:6.95,w:3.3,h:0.3,color:'6E8683',fontSize:9,align:'right'});
    await pptx.writeFile({fileName:'kpi-board-slide.pptx'});
    setStatus('PPTX downloaded — native, editable charts.');
  }catch(e){ setStatus('PPTX export failed: '+e.message, true); }
}
function setStatus(msg,err){ const el=document.getElementById('ex-status'); el.textContent=msg; el.className='ex-status'+(err?' err':''); }

/* ---------- init ---------- */
function init(){ wireControls(); buildSegmentOptions(); }
if (typeof window!=='undefined'){
  window.BOARD={S,refreshBoard,renderSlide,loadSample,exportPPTX};
  window.addEventListener('DOMContentLoaded', init);
}
