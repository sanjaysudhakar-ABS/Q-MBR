/* ============================================================================
   kpi-charts.js — framework-free SVG charts for the KPI board.

   Every metric tile renders one of four interchangeable chart types from a
   computed KPI view (see kpi.js → computeKpi): bar / line / area (the trend
   at the selected grain) and donut (composition for counts, a radial gauge
   otherwise). Trend charts draw on-mark value labels; donuts show values in
   the center and legend. The same builders produce a standalone, titled,
   deck-ready SVG that rasterises to a per-metric PNG — no external libraries.

   Depends on window.KPI (formatValue / axisValue).
============================================================================ */
(function (root) {
'use strict';
const KPI = root.KPI;

const C = { teal:'#0E6E68', tealHi:'#12b3a6', mint:'#2DE0C8', prior:'#9DB8B6', grid:'#E7E4DB',
  muted:'#6E8683', ink:'#0E3B3B', text:'#23403F', slide:'#F1EFE9', below:'#C0544B', faint:'#E1DED5' };
const SEQ = ['#0A4A46','#0E6E68','#3E9E97','#63B3AC','#9AC9C4','#C2DEDB','#E1EEEC'];   // sequential teal
const BANDS = { good:'#0E6E68', neutral:'#C7D3D1', bad:'#F0B49A' };

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
function niceMax(v){ if(v<=0) return 1; const p=Math.pow(10,Math.floor(Math.log10(v))); const n=v/p;
  return (n<=1?1:n<=2?2:n<=5?5:10)*p; }

/* Compact on-chart labels (prefer short forms for tight tiles). */
function markLabel(kpi, v){
  if(v==null) return '';
  switch(kpi.format){
    case 'hms': return KPI.axisValue(kpi, v);
    case 'pct': return (Math.round(v*10)/10)+'%';
    case 'nps': return (v>0?'+':'')+Math.round(v);
    case 'int': return Math.round(v).toLocaleString();
    case 'decimal': return (Math.round(v*10)/10).toFixed(1);
    case 'days': return (Math.round(v*10)/10).toFixed(1);
    case 'hours': return v<1 ? Math.round(v*60)+'m' : (Math.round(v*10)/10).toFixed(1)+'h';
    default: return KPI.axisValue(kpi, v) || KPI.formatValue(kpi, v);
  }
}
function labelStep(n){ return n<=24 ? 1 : Math.max(1, Math.ceil(n/12)); }
function shouldLabel(i, n, step){ return i%step===0 || i===n-1; }
function valueText(kpi, v, x, y){
  const label=esc(markLabel(kpi,v));
  // Halo stroke keeps labels readable on bars/lines without relying on hover.
  return `<text class="vlab" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="${C.ink}" stroke="#fff" stroke-width="3" paint-order="stroke fill" style="pointer-events:none">${label}</text>`;
}

/* ---- trend (bar / line / area) ---- */
function trendMarks(kpi, view, type, G){
  const { W,H,pL,pR,pT,pB } = G;
  const labels = view.trend ? view.trend.labels : [];
  const raw = view.trend ? view.trend.values : [];
  const nn = raw.filter(v=>v!=null);
  if(!nn.length) return `<text x="${W/2}" y="${H/2}" text-anchor="middle" font-size="12" fill="${C.muted}">no data in range</text>`;
  let mn=Math.min(...nn), mx=Math.max(...nn);
  if(kpi.target!=null){ mn=Math.min(mn,kpi.target); mx=Math.max(mx,kpi.target); }
  mn = (kpi.format==='pct'||kpi.higherBetter===true) ? mn*0.9 : Math.max(0, mn*0.85);
  const R=(mx-mn)||1; mx+=R*0.12; const R2=(mx-mn)||1;
  const n=raw.length, x=i=>pL+(i+0.5)*(W-pL-pR)/n, y=v=>H-pB-(v-mn)/R2*(H-pT-pB);
  const step=labelStep(n);
  let g='';
  for(let t=0;t<=2;t++){ const val=mn+R2*t/2, yy=y(val);
    g+=`<line x1="${pL}" y1="${yy.toFixed(1)}" x2="${W-pR}" y2="${yy.toFixed(1)}" stroke="${C.grid}" stroke-width="1"/>`
      +`<text x="${(pL-5).toFixed(1)}" y="${(yy+3).toFixed(1)}" text-anchor="end" font-size="9" fill="${C.muted}">${esc(KPI.axisValue(kpi,val))}</text>`; }
  let body='', vals='';
  if(type==='bar'){ const bw=(W-pL-pR)/n*0.6;
    raw.forEach((v,i)=>{ if(v==null) return; const h=Math.max(1,H-pB-y(v)), xx=x(i)-bw/2, hl=i===n-1;
      body+=`<rect x="${xx.toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2.5" fill="${hl?C.tealHi:C.teal}"/>`;
      if(shouldLabel(i,n,step)){
        const inside=h>=18;
        const ly=inside ? y(v)+12 : Math.max(pT+10, y(v)-5);
        vals+=valueText(kpi, v, x(i), ly);
      }
    });
  } else {
    const pts=[]; raw.forEach((v,i)=>{ if(v!=null) pts.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`); });
    if(type==='area' && pts.length){ const first=x(raw.findIndex(v=>v!=null)), last=x(n-1-[...raw].reverse().findIndex(v=>v!=null));
      body+=`<polygon points="${first.toFixed(1)},${H-pB} ${pts.join(' ')} ${last.toFixed(1)},${H-pB}" fill="rgba(14,110,104,0.12)"/>`; }
    body+=`<polyline points="${pts.join(' ')}" fill="none" stroke="${C.teal}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    raw.forEach((v,i)=>{
      if(v==null) return;
      const hl=i===n-1;
      body+=`<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${hl?3.2:2.4}" fill="${C.teal}" stroke="#fff" stroke-width="1.5"/>`;
      if(shouldLabel(i,n,step)){
        const ly=Math.max(pT+10, y(v)-9);
        vals+=valueText(kpi, v, x(i), ly);
      }
    });
  }
  if(kpi.target!=null){ const yy=y(kpi.target);
    body+=`<line x1="${pL}" y1="${yy.toFixed(1)}" x2="${W-pR}" y2="${yy.toFixed(1)}" stroke="${C.below}" stroke-width="1.2" stroke-dasharray="4 3"/>`;
    body+=`<text x="${(W-pR).toFixed(1)}" y="${(yy-4).toFixed(1)}" text-anchor="end" font-size="9" font-weight="700" fill="${C.below}" stroke="#fff" stroke-width="3" paint-order="stroke fill">tgt ${esc(markLabel(kpi,kpi.target))}</text>`;
  }
  let xl='', xstep=Math.max(1,Math.ceil(n/6));
  labels.forEach((mo,i)=>{ if(i%xstep===0) xl+=`<text x="${x(i).toFixed(1)}" y="${H-6}" text-anchor="middle" font-size="8.5" fill="${C.muted}">${esc(mo)}</text>`; });
  let hit=''; raw.forEach((v,i)=>{ if(v==null) return; const bw=(W-pL-pR)/n;
    hit+=`<rect class="hit" x="${(x(i)-bw/2).toFixed(1)}" y="${pT}" width="${bw.toFixed(1)}" height="${(H-pT-pB).toFixed(1)}" fill="transparent" data-l="${esc(labels[i]||'')}" data-v="${esc(KPI.formatValue(kpi,v))}"/>`; });
  // Value labels last so they stay visible above hover hit areas.
  return g+body+xl+hit+vals;
}

/* ---- donut: composition for counts, radial gauge otherwise ---- */
function donutMarks(kpi, view, opts, G){
  const { W,H } = G, cx=H/2+6, cy=H/2, r=H*0.34, ring=r*0.42;
  const p=(a,rr)=>[cx+rr*Math.cos(a), cy+rr*Math.sin(a)];
  const arc=(a0,a1,col,gap)=>{ const [x0,y0]=p(a0+gap,r),[x1,y1]=p(a1-gap,r),large=(a1-a0)>Math.PI?1:0;
    return `<path d="M ${x0.toFixed(1)} ${y0.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" fill="none" stroke="${col}" stroke-width="${ring.toFixed(1)}"/>`; };
  let body='', hit='';
  const comp = kpi.format==='int' ? (opts.comp||null) : null;
  if(comp && comp.labels.length>1){
    // part-to-whole composition (top 6 + Other)
    let rows = comp.labels.map((l,i)=>({l, v:comp.values[i]})).filter(e=>e.v!=null && e.v>0).sort((a,b)=>b.v-a.v);
    if(rows.length>6){ const other=rows.slice(6).reduce((a,b)=>a+b.v,0); rows=rows.slice(0,6); rows.push({l:'Other',v:other}); }
    const total=rows.reduce((a,s)=>a+s.v,0)||1; let a0=-Math.PI/2;
    rows.forEach((s,i)=>{ const a1=a0+(s.v/total)*2*Math.PI; body+=arc(a0,a1,SEQ[Math.min(i,SEQ.length-1)],0.02);
      const [hx,hy]=p((a0+a1)/2,r);
      hit+=`<circle class="hit" cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${(ring/2).toFixed(1)}" fill="transparent" data-l="${esc(s.l)}" data-v="${esc(KPI.formatValue(kpi,s.v))}"/>`; a0=a1; });
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+2).toFixed(1)}" text-anchor="middle" font-size="20" font-weight="700" fill="${C.ink}">${esc(KPI.formatValue(kpi,total))}</text>`;
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+16).toFixed(1)}" text-anchor="middle" font-size="9" fill="${C.muted}">total</text>`;
    let lx=cx+r+ring/2+16, ly=cy-rows.length*9+6;
    rows.forEach((s,i)=>{
      const pct=Math.round(s.v/total*100);
      body+=`<rect x="${lx}" y="${(ly-8).toFixed(1)}" width="9" height="9" rx="2" fill="${SEQ[Math.min(i,SEQ.length-1)]}"/>`
        +`<text x="${lx+14}" y="${ly.toFixed(1)}" font-size="10" fill="${C.text}">${esc(s.l)} · ${esc(KPI.formatValue(kpi,s.v))} (${pct}%)</text>`;
      ly+=17;
    });
  } else if(kpi.format==='nps' && opts.bands){
    const b=opts.bands, total=b.promoters+b.passives+b.detractors||1; let a0=-Math.PI/2;
    [['Promoters',b.promoters,BANDS.good],['Passives',b.passives,BANDS.neutral],['Detractors',b.detractors,BANDS.bad]].forEach(([l,v,col])=>{
      const a1=a0+(v/total)*2*Math.PI; body+=arc(a0,a1,col,0.03); const [hx,hy]=p((a0+a1)/2,r);
      hit+=`<circle class="hit" cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${(ring/2).toFixed(1)}" fill="transparent" data-l="${l}" data-v="${v.toLocaleString()}"/>`; a0=a1; });
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+2).toFixed(1)}" text-anchor="middle" font-size="20" font-weight="700" fill="${C.ink}">${view.headline==null?'—':KPI.formatValue(kpi,view.headline)}</text>`;
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+16).toFixed(1)}" text-anchor="middle" font-size="9" fill="${C.muted}">NPS</text>`;
    let lx=cx+r+ring/2+16, ly=cy-24;
    [['Promoters',b.promoters,BANDS.good],['Passives',b.passives,BANDS.neutral],['Detractors',b.detractors,BANDS.bad]].forEach(([l,v,col])=>{
      const pct=Math.round(v/total*100);
      body+=`<rect x="${lx}" y="${(ly-8).toFixed(1)}" width="9" height="9" rx="2" fill="${col}"/><text x="${lx+14}" y="${ly.toFixed(1)}" font-size="10" fill="${C.text}">${l} · ${v.toLocaleString()} (${pct}%)</text>`; ly+=18; });
  } else if(opts.catBands && opts.catBands.responses>0){
    // CES / CSAT category distribution (top-2 box vs rest)
    const b=opts.catBands, total=b.responses||1; let a0=-Math.PI/2;
    [[b.positiveLabel,b.positive,BANDS.good],[b.otherLabel,b.other,BANDS.neutral]].forEach(([l,v,col])=>{
      const a1=a0+(v/total)*2*Math.PI; body+=arc(a0,a1,col,0.03); const [hx,hy]=p((a0+a1)/2,r);
      hit+=`<circle class="hit" cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="${(ring/2).toFixed(1)}" fill="transparent" data-l="${esc(l)}" data-v="${v.toLocaleString()}"/>`; a0=a1; });
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+2).toFixed(1)}" text-anchor="middle" font-size="20" font-weight="700" fill="${C.ink}">${view.headline==null?'—':esc(KPI.formatValue(kpi,view.headline))}</text>`;
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+16).toFixed(1)}" text-anchor="middle" font-size="9" fill="${C.muted}">${esc(b.headlineLabel||'')}</text>`;
    let lx=cx+r+ring/2+16, ly=cy-16;
    [[b.positiveLabel,b.positive,BANDS.good],[b.otherLabel,b.other,BANDS.neutral]].forEach(([l,v,col])=>{
      const pct=Math.round(v/total*100);
      body+=`<rect x="${lx}" y="${(ly-8).toFixed(1)}" width="9" height="9" rx="2" fill="${col}"/><text x="${lx+14}" y="${ly.toFixed(1)}" font-size="10" fill="${C.text}">${esc(l)} · ${v.toLocaleString()} (${pct}%)</text>`; ly+=18; });
  } else {
    // radial gauge of the headline value within a sensible range
    const val=view.headline;
    if(val==null) return `<text x="${W/2}" y="${H/2}" text-anchor="middle" font-size="12" fill="${C.muted}">no data</text>`;
    const max = kpi.format==='pct'?100 : kpi.format==='nps'?100 : niceMax(Math.max(val, kpi.target||0, ...(view.trend?view.trend.values.filter(v=>v!=null):[val])));
    const min = kpi.format==='nps'?-100:0, frac=Math.max(0,Math.min(1,(val-min)/((max-min)||1)));
    const a0=-Math.PI/2, a1=a0+frac*2*Math.PI;
    body+=arc(-Math.PI/2, 1.5*Math.PI, C.faint, 0);          // track
    if(frac>0.001) body+=arc(a0,a1,C.teal,0);                 // value
    if(kpi.target!=null){ const tf=Math.max(0,Math.min(1,(kpi.target-min)/((max-min)||1))), ta=-Math.PI/2+tf*2*Math.PI;
      const [tx0,ty0]=p(ta,r-ring/2-2),[tx1,ty1]=p(ta,r+ring/2+2);
      body+=`<line x1="${tx0.toFixed(1)}" y1="${ty0.toFixed(1)}" x2="${tx1.toFixed(1)}" y2="${ty1.toFixed(1)}" stroke="${C.below}" stroke-width="2"/>`; }
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+2).toFixed(1)}" text-anchor="middle" font-size="19" font-weight="700" fill="${C.ink}">${esc(KPI.formatValue(kpi,val))}</text>`;
    body+=`<text x="${cx.toFixed(1)}" y="${(cy+16).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="${C.muted}">of ${esc(KPI.axisValue(kpi,max))}</text>`;
    hit+=`<circle class="hit" cx="${cx}" cy="${cy}" r="${r}" fill="transparent" data-l="${esc(kpi.label)}" data-v="${esc(KPI.formatValue(kpi,val))}"/>`;
    let lx=cx+r+ring/2+16, ly=cy-4;
    body+=`<rect x="${lx}" y="${ly-8}" width="9" height="9" rx="2" fill="${C.teal}"/><text x="${lx+14}" y="${ly}" font-size="10.5" fill="${C.text}">Current ${esc(KPI.formatValue(kpi,val))}</text>`;
    if(kpi.target!=null) body+=`<line x1="${lx+1}" y1="${ly+13}" x2="${lx+9}" y2="${ly+13}" stroke="${C.below}" stroke-width="2"/><text x="${lx+14}" y="${ly+16}" font-size="10.5" fill="${C.text}">Target ${esc(KPI.formatValue(kpi,kpi.target))}</text>`;
  }
  return body+hit;
}

function chartSVG(kpi, view, type, W, H, opts){
  opts = opts || {};
  const inner = type==='donut' ? donutMarks(kpi, view, opts, {W,H})
    : trendMarks(kpi, view, type, {W,H,pL:36,pR:12,pT:22,pB:20});
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="xMidYMid meet" font-family="'Avenir Next','Segoe UI','Helvetica Neue',sans-serif">${inner}</svg>`;
}

/* ---- deck-ready standalone SVG → PNG ---- */
function exportSVG(kpi, view, type, meta){
  const W=560,H=380,pad=28;
  const d=meta.delta||{cls:'flat',txt:'— vs prior'}, st=meta.status||{cls:'none',txt:'No target'};
  const chart = type==='donut' ? donutMarks(kpi,view,meta.opts||{},{W:W-2*pad,H:210})
    : trendMarks(kpi,view,type,{W:W-2*pad,H:210,pL:44,pR:16,pT:26,pB:24});
  const stColor={good:'#0E6E68',watch:'#B9852B',below:'#C0544B',none:'#6E8683'}[st.cls];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Avenir Next','Segoe UI','Helvetica Neue',sans-serif">
    <rect width="${W}" height="${H}" fill="${C.slide}"/>
    <text x="${pad}" y="${pad+8}" font-size="19" font-weight="700" fill="${C.ink}">${esc(kpi.label)}</text>
    <text x="${pad}" y="${pad+28}" font-size="11.5" fill="${C.muted}">${esc(meta.sub||kpi.unit||'')}</text>
    <text x="${W-pad}" y="${pad+10}" text-anchor="end" font-size="30" font-weight="750" fill="${C.ink}">${esc(view.headline==null?'—':KPI.formatValue(kpi,view.headline))}</text>
    <text x="${W-pad}" y="${pad+30}" text-anchor="end" font-size="12" font-weight="700" fill="${d.cls==='bad'?C.below:d.cls==='good'?C.teal:C.muted}">${esc(d.txt)}</text>
    <g transform="translate(${pad},${pad+50})">${chart}</g>
    <rect x="${pad}" y="${H-40}" width="11" height="11" rx="3" fill="${stColor}"/>
    <text x="${pad+18}" y="${H-31}" font-size="12" font-weight="700" fill="${stColor}">${esc(st.txt)}</text>
    <text x="${W-pad}" y="${H-31}" text-anchor="end" font-size="10.5" fill="${C.muted}">${esc(meta.footer||'')}</text>
  </svg>`;
}
function exportPNG(kpi, view, type, meta, filename){
  const svg=exportSVG(kpi,view,type,meta), scale=3, img=new Image();
  img.onload=()=>{ const cv=document.createElement('canvas'); cv.width=560*scale; cv.height=380*scale;
    const ctx=cv.getContext('2d'); ctx.scale(scale,scale); ctx.drawImage(img,0,0,560,380);
    cv.toBlob(b=>{ const a=document.createElement('a'); a.href=URL.createObjectURL(b);
      a.download=filename||(kpi.id+'.png'); a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000); }); };
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}

const API = { chartSVG, exportPNG, colors:C };
root.KPICharts = API;
if (typeof module!=='undefined' && module.exports) module.exports = API;

})(typeof window!=='undefined' ? window : globalThis);
