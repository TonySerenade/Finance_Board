"use strict";

const $ = selector => document.querySelector(selector);
const last = xs => xs.at(-1);
const level = row => last(row.points)?.[1];
const dateOf = row => last(row.points)?.[0];
const previous = row => row.points.at(-2)?.[1];
const color = value => value > 0 ? "up" : value < 0 ? "down" : "muted";
const num = (x, p=2, sign=false) => Number.isFinite(x)
  ? (sign && x > 0 ? "+" : "") + x.toLocaleString("fr-FR", {
      minimumFractionDigits:p, maximumFractionDigits:p
    }) : "—";

function dateLabel(day, frequency="D", short=false) {
  if (!day) return "—";
  const [y,m,d] = day.split("-");
  if (frequency === "Q") return `T${Math.ceil(+m/3)} ${y}`;
  if (frequency === "M") return m+"/"+y;
  return d+"/"+m+(short ? "" : "/"+y.slice(-2));
}

function change(row, before=previous(row), now=level(row)) {
  if (now == null || before == null) return null;
  if (row.group === "rates") return (now-before)*100;
  if (row.group === "macro") return now-before;
  return before ? (now/before-1)*100 : null;
}

function changeText(row, x) {
  if (x == null) return "—";
  if (row.group==="rates") return num(x,1,true)+" pb";
  if (row.group==="macro") return num(x,row.unit==="pers." ? 0 : 2,true)+(row.unit==="%" ? " pt" : " "+row.unit);
  return num(x,2,true)+"%";
}

function spark(row) {
  const values = row.points.slice(-30).map(point=>point[1]);
  if (values.length<2) return '<span class="muted">—</span>';
  const lo = Math.min(...values), span = Math.max(...values)-lo;
  const path = values.map((v,i)=>`${i?"L":"M"}${(i*100/(values.length-1)).toFixed(2)},${span?(22-(v-lo)/span*20).toFixed(2):12}`).join("");
  return `<svg aria-hidden="true" class="spark ${color(change(row))}" viewBox="0 0 100 24" preserveAspectRatio="none">
    <path d="${path}L100 24H0Z" fill="currentColor" opacity=".09"/>
    <path d="${path}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="1.25"/></svg>`;
}

function periodPoints(row, period) {
  const points = row.points;
  if (!points.length || period==="MAX") return points;
  const end = new Date(dateOf(row)+"T00:00:00Z");
  const day = end.getUTCDate();
  end.setUTCDate(1);
  if (period==="YTD") end.setUTCMonth(0);
  else {
    end.setUTCMonth(end.getUTCMonth()-Number(period));
    const maxDay = new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate();
    end.setUTCDate(Math.min(day,maxDay));
  }
  const start = end.toISOString().slice(0,10);
  // YTD is measured from the last close of the previous calendar year.
  const first=points.findIndex(([d])=>d>=start);
  return points.slice(period==="YTD" ? Math.max(0,first-1) : first);
}

// Only compare matching dates. Scaling to 100 requires positive base values.
function plotSeries(row, other, period) {
  const pts=periodPoints(row,period);
  if (!other) return pts;
  const map=new Map(other.points);
  const pairs=pts.filter(([d])=>map.has(d)).map(([d,v])=>[d,v,map.get(d)]);
  if (pairs.length<2 || pairs[0][1]<=0 || pairs[0][2]<=0) return [];
  return pairs.map(([d,v,w])=>[d,100*v/pairs[0][1],100*w/pairs[0][2]]);
}

function drawChart(row, other, period) {
  const box=$(".plot");
  if (!box) return;
  const pts=plotSeries(row,other,period);
  const w=box.clientWidth, h=box.clientHeight;
  if (pts.length<2 || w<120) {
    box.innerHTML=`<div class="empty">${row.pending && !pts.length?"Chargement des observations…":
      other?"Comparaison indisponible sur cette période":
      row.url&&row.points.length===1?"Un seul relevé public. Sélectionne l’autre source pour voir l’historique.":"Historique insuffisant sur cette période"}</div>`;
    box.onpointermove=null;
    return;
  }
  const precision=other?2:row.precision;
  const levels=pts.flatMap(p=>p.slice(1));
  const min=Math.min(...levels), max=Math.max(...levels);
  const pad=Math.max((max-min)*.115,Math.abs(max)*.0001,10**-precision*2);
  const lo=min-pad, hi=max+pad;
  const labelWidth=Math.max(50, Math.max(num(lo,precision).length,num(hi,precision).length)*6.8+10);
  const right=w-labelWidth-5,bottom=h-23;
  const time=pts.map(p=>Date.parse(p[0]));
  const x=i=>3+(right-5)*(time[i]-time[0])/(last(time)-time[0]);
  const y=v=>9+(hi-v)/(hi-lo)*(bottom-9);
  const path=n=>pts.map((p,i)=>(i?"L":"M")+x(i).toFixed(2)+" "+y(p[n]).toFixed(2)).join("");
  const endpoint=y(last(pts)[1]);
  let grid="";
  for(let i=0;i<5;i++){
    const v=hi-(hi-lo)*i/4, dy=y(v);
    grid+=`<path d="M2 ${dy}H${right}" stroke="#28313c" stroke-dasharray="3 3"/>`;
    if(Math.abs(dy-endpoint)>14) grid+=`<text x="${w-4}" y="${dy+3}" text-anchor="end">${num(v,precision)}</text>`;
  }
  const ticks=Math.min(w<420?4:6,pts.length);
  for(let i=0;i<ticks;i++){
    const n=Math.round(i*(pts.length-1)/(ticks-1));
    const label=last(time)-time[0]>300*86400000?"M":row.frequency;
    grid+=`<path d="M${x(n)} 9V${bottom}" stroke="#212932" stroke-dasharray="3 3"/>
      <text x="${x(n)}" y="${h-5}" text-anchor="${i===0?"start":i===ticks-1?"end":"middle"}">${dateLabel(pts[n][0],label,true)}</text>`;
  }
  const line=path(1);
  box.innerHTML=`<svg role="img" aria-label="Historique ${row.name} de ${dateLabel(pts[0][0])} à ${dateLabel(last(pts)[0])}">
    <defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="#ff9d18" stop-opacity=".29"/><stop offset="1" stop-color="#ff9d18" stop-opacity=".012"/></linearGradient></defs>
    ${grid}<path d="${line}V${bottom}H3Z" fill="url(#fill)"/>
    ${other?`<path d="${path(2)}" stroke="var(--blue)" stroke-width="1.6" fill="none"/>`:""}
    <path d="${line}" stroke="var(--orange)" stroke-width="1.7" fill="none" stroke-linejoin="round"/>
    <path d="M2 ${endpoint}H${right+5}" stroke="var(--orange)" stroke-opacity=".55" stroke-dasharray="3 4"/>
    <circle cx="${right-2}" cy="${endpoint}" r="3" fill="var(--orange)"/>
    <rect x="${w-labelWidth}" y="${endpoint-9}" width="${labelWidth}" height="18" fill="var(--orange)"/>
    <text class="label" x="${w-4}" text-anchor="end" y="${endpoint+4}">${num(last(pts)[1],precision)}</text>
    <g class="hover"></g></svg><div class="tooltip" hidden></div>`;
  const mark=box.querySelector(".hover"), tip=box.querySelector(".tooltip");
  box.onpointermove=e=>{
    const cursor=e.clientX-box.getBoundingClientRect().left;
    let n=0;
    while(n<pts.length-1 && cursor>(x(n)+x(n+1))/2) n++;
    const [day,a,b]=pts[n];
    mark.innerHTML=`<path d="M${x(n)} 6V${bottom} M1 ${y(a)}H${right}" stroke="#abb8c9" stroke-dasharray="3 3"/>
      <circle cx="${x(n)}" cy="${y(a)}" r="3.5" stroke="white" fill="#ffa42b"/>
      ${other?`<circle cx="${x(n)}" cy="${y(b)}" r="3.5" stroke="white" fill="#65baff"/>`:""}`;
    tip.hidden=false;
    tip.innerHTML=`${dateLabel(day,row.frequency)}${row.archived||row.archive_dates?.includes(day)?" · Archive":""}<br><b class="accent">${row.key} ${num(a,precision)}</b>${other?`<br><b class="blue">${other.key} ${num(b)}</b>`:""}`;
    tip.style.top="10px";
    tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x(n)+(x(n)>right/2?-tip.offsetWidth-12:12)))+"px";
  };
  box.onpointerleave=()=>{mark.innerHTML="";tip.hidden=true;};
}

function curveChart(rows) {
  const usable=rows.filter(r=>r.points.length);
  if(usable.length<2) return '<div class="empty">Courbe indisponible</div>';
  const maps=usable.map(r=>new Map(r.points));
  const dates=[...maps[0].keys()].filter(d=>maps.every(m=>m.has(d)));
  if(!dates.length) return '<div class="empty">Aucune date commune</div>';
  const current=last(dates);
  const prior=dates.filter(d=>Date.parse(current)-Date.parse(d)>=30*86400000).at(-1);
  const days=[current,prior].filter(Boolean);
  const values=days.flatMap(day=>maps.map(m=>m.get(day)));
  const lo=Math.min(...values)-.05,hi=Math.max(...values)+.05;
  const x=i=>34+i*378/(maps.length-1),y=v=>178-160*(v-lo)/(hi-lo);
  let svg="";
  for(let i=0;i<5;i++){
    const v=lo+i*(hi-lo)/4;
    svg+=`<path d="M32 ${y(v)}H416" stroke="#28313c"/><text x="0" y="${y(v)+4}">${num(v)}</text>`;
  }
  days.forEach((day,j)=>{
    const ink=j?"#65baff":"#ffa42b";
    svg+=`<polyline points="${maps.map((m,i)=>x(i)+","+y(m.get(day))).join(" ")}" fill="none" stroke="${ink}" stroke-width="2" ${j?'stroke-dasharray="4 3"':""}/>`;
    maps.forEach((m,i)=>{
      const r=usable[i];
      svg+=`<circle cx="${x(i)}" cy="${y(m.get(day))}" r="3.6" fill="${ink}" data-key="${r.key}" style="cursor:pointer"><title>${r.name} · ${num(m.get(day),3)} % · ${dateLabel(day)}</title></circle>`;
      if(!j) svg+=`<text x="${x(i)}" y="199" text-anchor="middle">${r.key.slice(2).replace("MO","m")+(r.key.endsWith("MO")?"":"a")}</text>`;
    });
  });
  return `<div class="curve"><div class="legend"><span class="accent">━ ${dateLabel(current)}</span>${prior?`<span class="blue">┄ ${dateLabel(prior)}</span>`:""}</div><svg viewBox="0 0 435 210">${svg}</svg><small>Échéances à intervalles réguliers · ${maps.length} maturités disponibles</small></div>`;
}
