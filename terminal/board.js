"use strict";

const icons={
  search:'<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-1.6 6M20 4v7h-7"/>',
  bond:'<path d="M4 20V4m0 16h17M8 16v-3m5 3V9m5 7V5"/>',
  arrow:'<path d="M6 18 18 6M6 6h12v12"/>',
  expand:'<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  close:'<path d="M5 5l14 14m0-14L5 19"/>',
  star:'<path d="m12 2 3 6.5 7 1-5 5 1 7-6-3.5L6 21.5l1-7-5-5 7-1Z"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>'
};
const icon=(name,size=15,fill="none")=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon,16));
const flags={
 US:'<rect width="18" height="12" fill="white"/><path stroke="#d44d59" stroke-width="1.55" d="M0 1h18M0 4h18M0 7h18M0 10h18"/><rect width="8" height="6.5" fill="#315898"/><path stroke="white" stroke-dasharray="1 1.5" d="M1 2h7M1 4h7"/>',
 GB:'<rect width="18" height="12" fill="#23438c"/><path stroke="white" stroke-width="2.5" d="M0 0l18 12M18 0 0 12"/><path stroke="#d64051" d="M0 0l18 12M18 0 0 12"/><path stroke="white" stroke-width="4" d="M9 0v12M0 6h18"/><path stroke="#d64051" stroke-width="2.3" d="M9 0v12M0 6h18"/>',
 EU:'<rect width="18" height="12" fill="#1e48a6"/><circle cx="9" cy="6" r="3.7" fill="none" stroke="#ffd544" stroke-width="1.4" stroke-dasharray="1 1"/>',
 JP:'<rect width="18" height="12" fill="white"/><circle cx="9" cy="6" r="3.4" fill="#cb2038"/>',
 HK:'<rect width="18" height="12" fill="#d53544"/>'+Array.from({length:5},(_,i)=>`<ellipse cx="9" cy="3.9" rx="1" ry="1.85" fill="white" transform="rotate(${72*i} 9 6)"/>`).join(""),
 CA:'<rect width="18" height="12" fill="#e83943"/><rect x="4" width="10" height="12" fill="white"/><path d="M9 2l1 3 2-1-1 4-2 2-2-2-1-4 2 1Z" fill="#e83943"/>'
};
for(const [country,colors] of Object.entries({FR:["#2256b6","white","#e74a56"],IT:["#159565","white","#e84a55"],BE:["#101217","#ffdb37","#ed384b"],DE:["#131313","#e63c43","#fdd048"],ES:["#d1303b","#ffcf30","#d1303b"]})){
  const vertical=["FR","IT","BE"].includes(country);
  flags[country]=colors.map((c,i)=>`<rect fill="${c}" x="${vertical?6*i:0}" y="${vertical?0:4*i}" width="${vertical?6:18}" height="${vertical?12:4}"/>`).join("");
}
const flag=c=>c==="XX"?'<span class="symbol">◈</span>':flags[c]?`<svg class="flag" role="img" aria-label="${c}" viewBox="0 0 18 12">${flags[c]}</svg>`:`<span class="flag">${c}</span>`;
const screens={home:"Vue d’ensemble",portfolio:"Portefeuille",news:"Actualités",indices:"Indices",stocks:"Actions",etf:"ETF",rates:"Taux souverains",macro:"Macro",cross:"FX, matières & crypto",favorites:"Favoris"};
const frequencies={D:"Quotidien",W:"Hebdomadaire",M:"Mensuel",Q:"Trimestriel"};
const regions={US:"US",CA:"US",BR:"US",JP:"Asie",HK:"Asie",TW:"Asie",KR:"Asie",CN:"Asie",IN:"Asie",AU:"Asie"};
const region=r=>regions[r.country]||"Europe";
const storage="financeBoard.v1";
let saved={};
try {saved=JSON.parse(localStorage.getItem(storage))||{};} catch {}
const state={
  official:{macro:false,rates:false}, page:"home", key:saved.key||"SPX", favorites:new Set(Array.isArray(saved.favorites)?saved.favorites:[]),
  compare:null, period:"3", sort:null, filter:"Tous", stocks:"US", cross:"Tous", macro:"Tous", rates:"10 ans"
};
function persist(){
  try {localStorage.setItem(storage,JSON.stringify({favorites:[...state.favorites],key:state.key}));} catch {}
}
let rows=[], byKey={}, payload={}, pollTimer, refreshUntil=0, fitTimer, lastHeight;
const at=key=>byKey[key];
const modal=$("#dialog");
const star=r=>`<button class="star ${state.favorites.has(r.key)?"on":""}" data-star="${r.key}" title="Favoris" aria-label="Favori ${r.name}" aria-pressed="${state.favorites.has(r.key)}">${icon("star",15,state.favorites.has(r.key)?"currentColor":"none")}</button>`;
const expand=page=>`<button class="expand" data-page="${page}" aria-label="Ouvrir ${screens[page]}" title="Ouvrir ${screens[page]}">${icon("expand",14)}</button>`;
const valueText=r=>level(r)==null?(r.pending?"…":"—"):num(level(r),r.unit==="pers."?0:r.precision);
const sourceLabel=r=>(r.via||r.source)+(r.archived?" · A":"");
const isBenchmark=r=>r.group==="rates"&&r.key.endsWith("10M");
function chooseSources(){
  rows=payload.items.map(r=>r.te?.points.length&&!state.official[r.group]?r.te:r);
  byKey=Object.fromEntries(rows.map(r=>[r.key,r]));
}
function sourceControl(group){
  const rates=group==="rates", active=state.official[group];
  const official=rates?"Mensuel · BCE / FRED":"Historique FRED";
  return `<div class="sources" role="group" aria-label="Source des données">
    <button data-provider="te" data-group="${group}" aria-pressed="${!active}">Trading Economics${rates?" · jour":""}</button>
    <button data-provider="official" data-group="${group}" aria-pressed="${active}">${official}</button></div>`;
}
const statusText=r=>r.archived?"Archive":r.pending?"Chargement":r.error?(r.points.length?"En cache":"Indisponible"):r.stale?"Ancienne":"Disponible";
const dateText=r=>`<span class="stamp ${r.archived||r.stale||r.error?"stale":""}">${r.archived?"A · ":r.stale||r.error?"! ":""}${dateLabel(dateOf(r),r.frequency)}</span>`;
const delta=r=>`<span class="num ${color(change(r))}">${changeText(r,change(r))}</span>`;
const panel=(title,controls,body,cls="")=>`<section class="panel ${cls}"><div class="panel-head"><h2>${title}</h2><div class="tools">${controls}</div></div>${body}</section>`;
const foot=(left,right)=>`<div class="panel-foot"><span>${left}</span>${right}</div>`;
const choices=(key,values)=>values.map(v=>`<button class="${state[key]===v?"active":""}" data-filter="${key}" data-value="${v}">${v}</button>`).join("");
const groupRows=key=>rows.filter(r=>key==="cross"?["fx","commodities","crypto"].includes(r.group):key==="favorites"?state.favorites.has(r.key):r.group===key);
function filtered(group,f){
  return groupRows(group).filter(r=>{
    if(f==="Tous") return true;
    if(f==="UST") return r.group==="rates"&&!isBenchmark(r);
    if(f==="10 ans") return isBenchmark(r);
    if(f==="FX") return r.group==="fx";
    if(f==="Crypto") return r.group==="crypto";
    if(f==="Matières") return r.group==="commodities";
    if(f==="Crédit") return ["HY","IG"].includes(r.key);
    if(f==="Amériques") return region(r)==="US";
    return region(r)===f;
  });
}

function send(type,extra={}){
  window.parent.postMessage({isStreamlitMessage:true,type:"streamlit:"+type,...extra},location.origin);
}
function notifyHost(action){
  send("setComponentValue",{value:{action,id:Date.now()+"-"+Math.random()},dataType:"json"});
}
function fit(){
  const height=Math.ceil(Math.max($("#board").getBoundingClientRect().height,
    modal.open?Math.min(800,modal.scrollHeight+90):0))+2;
  if(height!==lastHeight){send("setFrameHeight",{height});lastHeight=height;}
}
function clock(){
  const now=new Date();
  $("#clocks").innerHTML=[["PAR","Europe/Paris"],["NYC","America/New_York"],["TYO","Asia/Tokyo"]].map(([label,timeZone])=>
    `<div><span>${label}</span>${now.toLocaleTimeString("fr-FR",{timeZone,hour:"2-digit",minute:"2-digit",second:"2-digit"})}</div>`).join("");
  const refresh=$('[data-action="refresh"]');
  const wait=Math.max(0,Math.ceil((refreshUntil-Date.now())/1000));
  refresh.disabled=!!wait;
  refresh.title=wait?"Actualisation dans "+wait+" s":"Actualiser les données";
  refresh.innerHTML=wait?`<small>${wait}s</small>`:icon("refresh",16);
}
function topBar(){
  const count=rows.filter(r=>r.points.length&&!r.archived).length;
  const archives=rows.filter(r=>r.archived).length;
  $("nav").innerHTML=Object.entries(screens).map(([k,label])=>`<button data-page="${k}" class="${state.page===k?"active":""}">${k==="favorites"?icon("star",14):""}${label}${k==="favorites"&&state.favorites.size?" ("+state.favorites.size+")":""}</button>`).join("")+
      `<button class="status" data-action="info"><span class="dot ${payload.pending||count<rows.length?"accent":"up"}"></span>${payload.pending?"CHARGEMENT": "DIFFÉRÉ"} · ${count}/${rows.length}</button>`;
  $("#tape").innerHTML=["SPX","NDX","CAC","US10","EURUSD","BRENT"].map(at).filter(Boolean).map(r=>
    `<button class="quote" data-key="${r.key}" title="${r.name} · ${dateLabel(dateOf(r))} · ${r.unit}">
      <b>${r.name}${r.archived?" · A":r.stale||r.error?" !":""}</b>${delta(r)}<strong>${valueText(r)}${level(r)!=null&&r.unit==="%"?"%":""}</strong>${spark(r)}</button>`).join("");
  $("#wire").innerHTML=wire();
  const notices=[];
  if(archives)notices.push(`<b>ARCHIVE · ${archives} séries</b> — valeurs marquées A, relevés des 21 et 22/12/2026. ${payload.pending?"Actualisation en cours…":"Vérifie les dates d’observation."}`);
  if(rows.some(r=>r.error))notices.push('<button data-action="errors">Diagnostic des sources</button>');
  if(!count&&!payload.pending)notices.push('<button data-action="refresh">Réessayer</button>');
  $("#notice").innerHTML=notices.join(" &nbsp; ");
  const missing=rows.filter(r=>r.error&&!r.points.length).length;
  const old=rows.filter(r=>(r.archived||r.error||r.stale)&&r.points.length).length;
  $("footer").innerHTML=`<span><span class="dot ${old||missing?"accent":"up"}"></span>Trading Economics · Yahoo Finance · BCE · FRED · Données différées</span>
      ${missing||old?`<button class="accent" data-action="errors">${missing} indisponibles · ${old} anciennes ou en cache</button>`:""}
      <button data-action="info">${icon("info",14)}Sources & calculs</button>
      ${state.page==="news"?"":`<button data-action="export">${icon("download",14)}Exporter CSV</button>`}`;
}

const columns={
  name:["Instrument",r=>r.name], price:["Dernier",level], delta:["Séance",change],
  rolling:["24 h",r=>Metrics.rolling(r)], week:["7 j",r=>Metrics.performance(r,"7 j")],
  month:["30 j",r=>Metrics.performance(r,"30 j")], ytd:["YTD",r=>Metrics.performance(r,"YTD")],
  date:["Date",dateOf], prior:["Préc.",previous], unit:["Unité",r=>r.unit],
  source:["Source",sourceLabel], spread:["vs Bund",r=>r.spread?.[1]], trend:["Tendance",null],
  yield:["Taux",level], bp:["Δ pb",change], diff:["Écart",change],
  symbol:["Code",r=>r.key], favorite:["",null]
};
function compactUnit(r,wide){
  return !wide && r.group==="macro" ? " "+r.unit : "";
}
function cell(r,k,wide) {
  switch(k){
    case "name":return `<span class="name">${r.group==="stocks"&&!wide?`<b>${r.key}</b>`:flag(r.country)}${r.name}${!wide&&(r.archived||r.stale||r.error)?`<span class="accent">${r.archived?"A":"!"}</span>`:""}</span>`;
    case "source":return `<span class="muted">${sourceLabel(r)}</span>`;
    case "symbol":return `<span class="symbol">${r.key}</span>`;
    case "date":return dateText(r);
    case "price":return valueText(r)+(level(r)!=null?compactUnit(r,wide):"");
    case "rolling":case "week":case "month":case "ytd":return performanceCell(r,columns[k][0]);
    case "yield":return valueText(r)+(level(r)!=null?" %":"");
    case "delta":case "diff":return delta(r);
    case "bp":return `<span class="${color(change(r))}">${num(change(r),1,true)}</span>`;
    case "prior":return `<span class="muted">${num(previous(r),r.unit==="pers."?0:r.precision)}${previous(r)!=null?compactUnit(r,wide):""}</span>`;
    case "spread":return r.key==="DE10M"?'<span class="muted">Réf.</span>':r.spread?`<span class="${r.spread_archived||r.spread[0]!==dateOf(r)?"accent":"blue"}" title="${dateLabel(r.spread[0],r.frequency)}">${num(r.spread[1],0,true)} pb${r.spread_archived?" A":r.spread[0]!==dateOf(r)?"*":""}</span>`:"—";
    case "trend":return spark(r);
    case "unit":return `<span class="muted">${r.unit}</span>`;
    case "favorite":return star(r);
  }
}
function sorted(data){
  if(!state.sort) return data;
  const {key,dir}=state.sort, read=columns[key][1];
  return [...data].sort((a,b)=>{
    const x=read(a),y=read(b);
    if(x==null || y==null) return (x==null)-(y==null);
    return dir*(typeof x==="string"?x.localeCompare(y):x-y);
  });
}
function table(data,cols,wide=false){
  if(!data.length) return '<div class="empty">Sélectionne ☆ sur un instrument pour le retrouver ici.</div>';
  const head=cols.map(k=>{
    const [label,read]=columns[k];
    const marker=state.sort?.key===k?(state.sort.dir===1?" ↑":" ↓"):"";
    return `<th>${wide&&read?`<button data-sort="${k}">${label}${marker}</button>`:label}</th>`;
  }).join("");
  const body=data.map(r=>`<tr tabindex="0" data-key="${r.key}" class="${state.key===r.key?"selected":""}" title="${r.name} · ${sourceLabel(r)} · ${r.unit} · ${dateLabel(dateOf(r),r.frequency)}${r.stale?" · Ancienne":""}${r.error?" · Source indisponible":""}">
      ${cols.map(k=>`<td>${cell(r,k,wide)}</td>`).join("")}</tr>`).join("");
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function hero(){
  const r=at(state.key), other=at(state.compare);
  const original=payload.items.find(item=>item.key===r.key);
  const provider=original.te?`<div class="provider">${sourceControl(r.group)}
    <div><span>${sourceLabel(r)} · ${r.points.length} obs.</span>
    <a href="${original.te.url}" target="_blank" rel="noopener noreferrer">Graphique TE ↗</a></div></div>`:"";
  const pts=periodPoints(r,state.period), levels=pts.map(p=>p[1]);
  const variation=pts.length>1?change(r,pts[0][1]):null;
  const options=["M","Q"].includes(r.frequency)?[["12","1A"],["36","3A"],["60","5A"],["MAX","MAX"]]:
    [["1","1M"],["3","3M"],["6","6M"],["YTD","YTD"],["12","1A"],["MAX","MAX"]];
  const ranges=options.map(([k,label])=>`<button data-period="${k}" class="${state.period===k?"active":""}">${label}</button>`).join("");
  const bound=op=>levels.length?num(op(...levels),r.precision):"—";
  const holding=book.positions.findIndex(p=>p.kind==="listed"&&p.key===r.key);
  const position=Metrics.tradable(r)?`<button class="link" ${holding<0?'data-action="add-current"':'data-edit="'+holding+'"'}>${holding<0?"+ Position":"Ma position"}</button>`:"";
  return panel("Graphique",`${position}<button data-action="search">${icon("search",14)} Changer</button><button data-action="history" title="Exporter la série" aria-label="Exporter la série">${icon("download",14)}</button>`,
    `<div class="summary"><div class="row top"><h1>${r.name}</h1><span class="symbol">${r.key}</span>${star(r)}
      <span class="meta">${frequencies[r.frequency]} · ${dateText(r)}</span></div>
      <div class="row value"><strong>${valueText(r)}</strong><small>${r.unit}</small>${delta(r)}<small>vs préc.</small></div></div>
      ${provider}${perfStrip(r)}<div class="ranges">${ranges}<button class="compare" data-action="compare">${other?icon("close",13)+other.key:"+ Comparer"}</button></div>
      ${other?`<div class="legend"><span class="accent">━ ${r.key}</span><span class="blue">━ ${other.key}</span>Base 100</div>`:""}
      <div class="plot"></div><div class="stats">
      <div><small>Bas période</small><b>${bound(Math.min)}</b></div><div><small>Haut période</small><b>${bound(Math.max)}</b></div>
      <div><small>Var. période</small><b class="${color(variation)}">${changeText(r,variation)}</b></div></div>`, "hero");
}

const filters={
  etf:["Tous","US","Europe"], indices:["Tous","Amériques","Europe","Asie"], stocks:["Tous","US","Europe","Asie"],
  rates:["10 ans","UST"], macro:["Tous","US","Europe","Crédit"],
  cross:["Tous","FX","Matières","Crypto"], favorites:[]
};
function overview(){
  const priceCols=["name","price","delta","rolling"];
  const idx=groupRows("indices").slice(0,10);
  const available=idx.filter(r=>level(r)!=null).length;
  const upCount=idx.filter(r=>change(r)>0).length;
  const downCount=idx.filter(r=>change(r)<0).length;
  const breadth=available?`<span><b class="up">▲ ${upCount}</b> &nbsp; <b class="down">▼ ${downCount}</b> &nbsp; sur ${available} indices</span>`:"Cours en points";
  const ust=state.rates==="UST";
  const macro=filtered("macro",state.macro);
  const cross=state.cross==="Tous"?[...groupRows("fx").slice(0,3),...groupRows("commodities").slice(0,3),...groupRows("crypto")]:filtered("cross",state.cross);
  const rateTable=table(filtered("rates",state.rates),["name","yield","bp",ust?"trend":"spread"]);
  return `<div class="grid">${
    panel("Indices mondiaux",expand("indices"),
      table(idx,priceCols)+foot(breadth,'<button data-page="indices">Tous les indices →</button>'),"indices")
    +hero()
    +panel("Taux souverains",choices("rates",filters.rates)+expand("rates"),
      rateTable+foot(ust?"Trésor US · quotidien":state.official.rates?"BCE / FRED · mensuel":"Trading Economics · jour",'<button data-page="rates">Courbe US →</button>')
      +(ust?"":foot("Dernière date commune",'<button data-action="info">Méthode</button>')),"yields")
    +panel("Actions",choices("stocks",filters.stocks.slice(1))+expand("stocks"),
      table(filtered("stocks",state.stocks).slice(0,8),priceCols)+foot("Devise locale",'<button data-page="stocks">Toutes les actions →</button>'),"stock")
    +panel("Indicateurs macro",choices("macro",["Tous","US","Europe"])+expand("macro"),
      table(macro.slice(0,8),["name","price","prior","date"])+foot(state.official.macro?"FRED":"Trading Economics",'<button data-page="macro">Macro & crédit →</button>'),"macro")
    +panel("Multi-actifs",choices("cross",filters.cross)+expand("cross"),
      table(cross.slice(0,8),priceCols)+foot("FX · matières · crypto",'<button data-page="cross">Tout afficher →</button>'),"cross")
  }</div><div class="news-layout home-news">${panel("Derniers titres",expand("news"),newsList(true))}${movers()}</div>`;
}
function instrumentInfo(r){
  const fields=[
    ["Identifiant",r.symbol],["Source",sourceLabel(r)],["Fréquence",frequencies[r.frequency]],
    ["Observation",dateText(r)],["Valeur précédente",num(previous(r),r.precision)+" "+r.unit],
    ["Statut",statusText(r)]
  ];
  if(r.spread) fields.push(["Écart au Bund · "+dateLabel(r.spread[0],r.frequency),num(r.spread[1],1,true)+" pb"]);
  return panel("Fiche instrument",star(r),`<div class="details">${fields.map(([name,v])=>`<span>${name}</span><b>${v}</b>`).join("")}</div>`,"info");
}
function slope(a,b){
  const ref=new Map(at(b).points);
  const pair=[...at(a).points].reverse().find(p=>ref.has(p[0]));
  return pair?num((pair[1]-ref.get(pair[0]))*100,1,true)+" pb · "+dateLabel(pair[0]):"—";
}
function detail(){
  const group=state.page, rates=group==="rates", data=sorted(filtered(group,state.filter));
  const cols=rates?["name","yield","bp",state.filter==="UST"?"prior":"spread","date","source","trend","favorite"]:
    ["name","symbol","price","unit",["favorites","macro"].includes(group)?"diff":"delta","date",...(group==="macro"?["source"]:["rolling","week","month","ytd"]),"trend","favorite"];
  const head=choices("filter",filters[group])+`<button data-action="export" title="Exporter CSV">${icon("download")}</button>`;
  const picker=(rates&&state.filter!=="UST"||group==="macro"&&state.filter!=="Crédit")?sourceControl(group):"";
  const curve=rates?panel("Courbe du Trésor US","<small>Rendements en %</small>",
    curveChart(filtered("rates","UST"))+foot("10 ans − 2 ans",slope("US10","US2"))+foot("30 ans − 5 ans",slope("US30","US5"))):"";
  return `<div class="detail">${panel(screens[group],head,picker+table(data,cols,true)+foot(data.length+" séries"+(data.some(r=>r.source==="Yahoo Finance")?" · 24 h disponibles sur "+data.filter(r=>Metrics.rolling(r)!=null).length+" lignes":""),'<button data-action="info">Sources & calculs</button>'))}
    <aside>${hero()}${curve||instrumentInfo(at(state.key))}</aside></div>`;
}
function render(reset=false){
  if(!rows.length)return;
  const scrollers=[...document.querySelectorAll(".scroll,.news-list")].map(e=>[e.scrollLeft,e.scrollTop]);
  const navPos=$("nav").scrollLeft;
  topBar();
  $("nav").scrollLeft=navPos;
  const input=$("#news-query input");
  const focus=input&&document.activeElement===input;
  const draft=input&&state.page==="news"&&!reset?[input.value,input.selectionStart,input.selectionEnd]:null;
  $("#content").innerHTML=state.page==="portfolio"?portfolioPage():state.page==="news"?newsPage():
    state.page==="home"?overview():detail();
  if(draft){
    const target=$("#news-query input");
    target.value=draft[0];
    if(focus){target.focus({preventScroll:true});target.setSelectionRange(draft[1],draft[2]);}
  }
  if(!reset) document.querySelectorAll(".scroll,.news-list").forEach((el,i)=>el.scrollTo(...(scrollers[i]||[0,0])));
  drawChart(at(state.key),at(state.compare),state.period);
  fit();
}

function showDialog(title,html){
  modal.innerHTML=`<div class="panel-head"><h2 id="modal-title">${title}</h2><button data-action="close" aria-label="Fermer">${icon("close",20)}</button></div>${html}`;
  modal.showModal();
  fit();
  modal.scrollIntoView({block:"nearest"});
}
function info(){
  const r=at(state.key);
  showDialog("Sources & calculs",`<div class="method">
    <p><b>${r.name} · ${r.symbol}</b><br>${sourceLabel(r)} · ${frequencies[r.frequency]} · ${dateText(r)} · ${r.unit}
    ${r.spread?"<br>Écart au Bund au "+dateLabel(r.spread[0],r.frequency):""}</p>
    <p><b>24 h</b> · Deux clôtures de bougies de 15 minutes séparées de 24 heures exactes en UTC. La dernière doit dater de 45 minutes au plus. Survole le chiffre pour voir les cours et heures de Paris. Un tiret indique des données manquantes ou un marché fermé. La colonne Séance compare les deux derniers cours journaliers.</p>
    <p><b>Performances</b> · 7 et 30 jours calendaires depuis le dernier cours, YTD depuis la fin de l’année précédente. Dernier cours disponible à la date de départ, au plus 7 jours avant. Hors dividendes. Ces mesures concernent les instruments Yahoo Finance.</p>
    <p><b>Portefeuille</b> · Positions longues en euros. Les devises sont converties au dernier taux EUR disponible, les pence en livres. L’impact de séance et sur 24 h applique les quantités actuelles à change constant. Aucune connexion au courtier. Les alertes restent locales.</p>
    <p><b>Marchés</b> · Yahoo Finance via yfinance. Dernier Close quotidien disponible, sans ajustement automatique des dividendes. La séance peut être en cours. Les matières premières suivent les contrats à terme et peuvent intégrer des changements d’échéance.</p>
    <p><b>Trading Economics</b> · Les pages publiques donnent les dernières publications de 16 indicateurs et les cotations à 10 ans de 9 pays. Les séries se complètent à chaque relevé pendant la session du serveur. Le dépôt BCE est daté de la décision. Les cours du jour peuvent encore évoluer. Le bouton de source bascule tout le tableau et son graphique.</p>
    <p><b>Historique des taux</b> · Taux à 10 ans mensuels de la BCE pour les pays de l’UE (séries de convergence IRS), de l’OCDE via FRED pour les autres pays. Écart au Bund sur la dernière date commune de la même source (* si différente de la date affichée). La courbe américaine utilise les taux quotidiens à maturité constante de FRED, alignés sur une date commune. 1 pb = 0,01 point de pourcentage.</p>
    <p><b>Macro</b> · FRED fournit les historiques complémentaires, le taux d’inflation implicite et les deux spreads de crédit. La date indique la période de référence. Taux annuels calculés sur le même mois un an plus tôt. Emplois non agricoles en variation mensuelle, en milliers. PIB réel américain en variation trimestrielle annualisée. OAS en %.</p>
    <p><b>Variation</b> · Dernière valeur contre l’observation précédente. Les mini-courbes couvrent au plus 30 observations. Les statistiques concernent la série principale sur la période choisie. Comparaison en base 100 sur les dates communes uniquement.</p>
    <p><b>Archive (A)</b> · En attendant une première réponse, ou en cas d’échec, les relevés du 21/12/2026 (FRED et UE) et du 22/12/2026 (Trading Economics) fournissent un historique limité. Les points archivés apparaissent dans les infobulles et les exports. Les taux UE archivés proviennent de publications des séries de convergence BCE et Eurostat. Un écart marqué A utilise au moins une observation archivée.</p>
    <p><b>Disponibilité</b> · Cache de 15 min pour Trading Economics et les marchés et 6 h pour FRED et la BCE. Le signe ! indique un échec de mise à jour ou une observation datant de plus de 5, 15, 75 ou 185 jours selon la fréquence quotidienne, hebdomadaire, mensuelle ou trimestrielle.</p>
    <p>Outil pédagogique · Données différées · / pour rechercher · Échap pour fermer.</p></div>`);
}
function search(mode){
  const compare=mode==="compare", issues=mode==="errors";
  showDialog(compare?"Comparer en base 100":issues?"Disponibilité des séries":"Recherche",
    '<input aria-label="Rechercher" placeholder="Nom, ticker, pays ou série…" autocomplete="off"><div id="results"></div>');
  const input=modal.querySelector("input");
  const normalize=s=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]/g,"");
  const candidates=rows.filter(r=>issues?(r.archived||r.stale||r.error):!compare||(r.key!==state.key&&r.frequency===at(state.key).frequency));
  let index=0;
  input.oninput=()=>{
    const query=normalize(input.value);
    const results=candidates.filter(r=>[r.name,r.key,r.country,r.symbol].some(v=>normalize(v).includes(query)));
    index=0;
    $("#results").innerHTML=results.map((r,i)=>`<button class="result ${i?"":"focus"}" data-${compare?"compare":"key"}="${r.key}">${flag(r.country)}<b class="symbol">${r.key}</b>${r.name}
       <span class="meta">${issues?statusText(r):r.symbol} · ${dateText(r)}</span></button>`).join("")||'<div class="empty">Aucun résultat</div>';
    if(issues)$("#results").querySelectorAll(".result").forEach((el,i)=>{
      const r=results[i], detail=document.createElement("small");
      detail.className="diagnostic";
      detail.textContent=[sourceLabel(r),r.error||statusText(r),dateLabel(dateOf(r),r.frequency)].join(" · ");
      el.appendChild(detail);
    });
    $("#results").scrollTop=0;
  };
  input.onkeydown=e=>{
    const choices=modal.querySelectorAll(".result");
    if(!choices.length)return;
    if(e.key==="Enter")choices[index].click();
    if(!["ArrowUp","ArrowDown"].includes(e.key))return;
    e.preventDefault();
    choices[index].classList.remove("focus");
    index=(index+(e.key==="ArrowUp"?-1:1)+choices.length)%choices.length;
    choices[index].classList.add("focus");
    choices[index].scrollIntoView({block:"nearest"});
  };
  input.oninput();
  input.focus();
}
function saveFile(name,data,type){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([data],{type}));
  link.download="FinanceBoard-"+name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
function download(history){
  const r=at(state.key);
  const data=state.page==="home"?rows:sorted(filtered(state.page,state.filter));
  const fields=!history&&state.page==="portfolio"?bookCsv():history?[["Code","Date","Valeur","Unité","Source","Série"],...r.points.map(([d,v])=>[r.key,d,v,r.unit,sourceLabel(r)+(!r.archived&&r.archive_dates?.includes(d)?" · A":""),r.symbol])]:
    [["Code","Nom","Zone","Date","Valeur","Unité","Précédent","Source","Série","Fréquence","Écart Bund (pb)","Date écart","Statut écart","Statut","24 h %","Début UTC","Fin UTC","7 j %","30 j %","YTD %"],
    ...data.map(t=>[t.key,t.name,t.country,dateOf(t),level(t),t.unit,previous(t),sourceLabel(t),t.symbol,frequencies[t.frequency],t.spread?.[1],t.spread?.[0],t.spread_archived?"Archive":"",statusText(t),Metrics.rolling(t),
      Metrics.rolling(t)!=null?t.rolling.start:"",Metrics.rolling(t)!=null?t.rolling.end:"",
      ...horizons.slice(2).map(h=>Metrics.performance(t,h))])];
  const quote=v=>{
    const value=typeof v==="number"?String(v).replace(".",","):String(v??"").replace(/^\s*[=+@-]/,"'$&");
    return '"'+value.replaceAll('"','""')+'"';
  };
  const csv=fields.map(row=>row.map(quote).join(";")).join("\r\n");
  saveFile((history?r.key:state.page)+".csv","\ufeff"+csv,"text/csv;charset=utf-8");
}

function select(key){
  const slow=r=>["M","Q"].includes(r.frequency);
  if(slow(at(key))!==slow(at(state.key)))state.period=slow(at(key))?"36":"3";
  state.key=key;
  state.compare=null;
  persist();
}
modal.addEventListener("close",fit);
document.addEventListener("submit",e=>{
  if(e.target.id!=="news-query")return;
  e.preventDefault();
  deskState.query=new FormData(e.target).get("query").trim();
  render(true);
});
document.addEventListener("click",e=>{
  const node=e.target.closest("button,[data-key]");
  if(!node||!rows.length||node.type==="submit"&&node.form)return;
  const d=node.dataset;
  if(d.action){
    switch(d.action){
      case "buy":return editPosition();
      case "add-current":return editPosition(-1,state.key);
      case "cash":return editCash();
      case "restore":return restoreBook();
      case "backup":return saveFile("positions-"+shortDate()+".json",JSON.stringify(book,null,2),"application/json");
      case "clear-query":deskState.query="";return render(true);
      case "related":deskState.news="Portefeuille";deskState.query="";state.page="news";return render(true);
      case "risk":return notifyHost("risk");
      case "refresh":
        if(Date.now()>=refreshUntil){
          refreshUntil=Date.now()+60000;
          clock();
          notifyHost("refresh");
        }
        return;
      case "info":return info();
      case "search":case "errors":return search(d.action);
      case "compare":
        if(!state.compare)return search("compare");
        state.compare=null;
        break;
      case "close":return modal.close();
      case "history":case "export":return download(d.action==="history");
    }
  }else if(d.edit!=null)return editPosition(Number(d.edit));
  else if(d.remove!=null)return removePosition(Number(d.remove));
  else if(d.desk){
    deskState[d.desk]=d.option;
    return render(true);
  }else if(d.provider){
    state.official[d.group]=d.provider==="official";
    chooseSources();
    state.compare=null;
    state.sort=null;
    state.period=["M","Q"].includes(at(state.key).frequency)?"36":"3";
  }else if(d.star){
    if(state.favorites.has(d.star)) state.favorites.delete(d.star);
    else state.favorites.add(d.star);
    persist();
  }else if(d.page){
    state.page=d.page;
    state.sort=null;
    state.filter=d.page==="rates"?"10 ans":"Tous";
    const list=filtered(d.page,state.filter);
    if(list.length&&!list.some(r=>r.key===state.key))select(list[0].key);
  }else if(d.filter){
    state[d.filter]=d.value;
    if(d.filter==="filter"){
      state.sort=null;
      const list=filtered(state.page,state.filter);
      if(list.length&&!list.some(r=>r.key===state.key))select(list[0].key);
    }
  }else if(d.period)state.period=d.period;
  else if(d.compare){state.compare=d.compare;modal.close();}
  else if(d.sort){
    state.sort={key:d.sort,dir:state.sort?.key===d.sort?-state.sort.dir:d.sort==="name"?1:-1};
  }else if(d.key||d.open){
    if(modal.open)modal.close();
    const key=d.open||d.key;
    if(d.open||["portfolio","news"].includes(state.page)){
      const item=at(key);
      state.page=["fx","commodities","crypto"].includes(item.group)?"cross":item.group;
      state.filter=item.group==="rates"?(isBenchmark(item)?"10 ans":"UST"):"Tous";
      state.sort=null;
    }
    select(key);
  }
  render(!!(d.page||d.filter||d.sort));
  if(d.page)$("nav .active").scrollIntoView({block:"nearest",inline:"nearest"});
  if(d.open||((d.key||d.compare)&&window.innerWidth<1081))$(".hero")?.scrollIntoView({block:"nearest"});
});
document.addEventListener("keydown",e=>{
  if(modal.open||!rows.length||e.target.matches("input,select,textarea"))return;
  if(e.key==="/"||((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k")){
    e.preventDefault();search("search");
  }
  if(e.key==="Enter"&&e.target.matches("tr[data-key]"))e.target.click();
});
window.addEventListener("resize",()=>{
  clearTimeout(fitTimer);
  fitTimer=setTimeout(()=>render(),80);
});
window.addEventListener("message",e=>{
  if(e.source!==window.parent||e.origin!==location.origin||e.data?.type!=="streamlit:render")return;
  updateSnapshot(e.data.args.snapshot);
});
function updateSnapshot(snapshot){
  const first=!rows.length;
  payload=snapshot;
  chooseSources();
  loadBook();
  if(!Object.hasOwn(byKey,state.key)) state.key="SPX";
  if(first&&["Q","M"].includes(at(state.key).frequency))state.period="36";
  if(payload.cooldown)refreshUntil=Date.now()+1000*payload.cooldown;
  render();
  clearTimeout(pollTimer);
  pollTimer=setTimeout(()=>notifyHost("poll"),payload.pending?2200:payload.deskPending?5000:300000);
}
clock();
setInterval(clock,1000);
new ResizeObserver(fit).observe($("#board"));
send("componentReady",{apiVersion:1});
