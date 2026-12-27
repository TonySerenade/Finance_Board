"use strict";

const bookStorage="financeBoard.portfolio.v1";
let book={version:1,cash:0,positions:[]}, bookWarning="", bookLoaded=false;
const deskState={news:"Tous", horizon:"Séance", movers:"Actions", query:"", shock:"50"};
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  .replaceAll('"',"&quot;").replaceAll("'","&#39;");
const money=(v,sign=false)=>v==null?"—":num(v,2,sign)+" €";
const percent=(v,sign=true)=>v==null?"—":num(v,2,sign)+" %";
const tinted=(v,s)=>`<span class="${color(v)}">${s}</span>`;
const parisTime=time=>new Date(time).toLocaleString("fr-FR",{timeZone:"Europe/Paris",day:"2-digit",
  month:"2-digit",hour:"2-digit",minute:"2-digit"}).replace(" à "," ");
const shortDate=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Paris"});
const switcher=(key,choices)=>choices.map(choice=>`<button data-desk="${key}" data-option="${choice}"
  class="chip ${deskState[key]===choice?"active":""}" aria-pressed="${deskState[key]===choice}">${choice}</button>`).join("");
const horizons=["Séance","24 h","7 j","30 j","YTD"];
function performanceCell(r,h){
  const move=Metrics.performance(r,h);
  const title=h!=="24 h"?h:move==null?r.rollingError?"Intrajournalier indisponible":"Pas de paire récente à 24 h d’intervalle":
    `${parisTime(r.rolling.start)} → ${parisTime(r.rolling.end)} · Paris · ${num(r.rolling.before,r.precision)} → ${num(r.rolling.after,r.precision)}`;
  return `<span class="${color(move)}" title="${title}">${percent(move)}</span>`;
}
function perfStrip(r){
  if(r.source!=="Yahoo Finance")return "";
  return `<div class="perf">${horizons.map(h=>`<div><small>${h}</small>${performanceCell(r,h)}</div>`).join("")}</div>`;
}
function loadBook(){
  if(bookLoaded)return;
  bookLoaded=true;
  try{
    const raw=localStorage.getItem(bookStorage);
    if(raw)book=Metrics.validate(JSON.parse(raw),byKey);
  }catch{bookWarning="Sauvegarde locale inaccessible ou incompatible. Exporte tes positions avant de quitter.";}
}
function saveBook(next){
  book=Metrics.validate(next,byKey);
  try{localStorage.setItem(bookStorage,JSON.stringify(book));bookWarning="";}
  catch{bookWarning="Stockage local indisponible. Exporte une sauvegarde avant de quitter.";}
}
const markedBook=()=>Metrics.portfolio(book,byKey);
function articleLink(a){
  let u;
  try{u=new URL(a.url);}catch{return "";}
  if(u.protocol!=="https:"||u.username||u.password)return "";
  return `<a class="headline" target="_blank" rel="noopener noreferrer" href="${esc(u.href)}">${esc(a.title)} ${icon("arrow",12)}</a>`;
}
function wire(){
  const a=payload.news?.[0], b=markedBook();
  return `<div class="wire"><button data-page="news" class="wire-label">FIL INFO ${icon("arrow",12)}</button>
    ${a?`<time>${parisTime(a.time)}</time><span>${esc(a.source)}${a.cached?" · cache":""}</span>${articleLink(a)}`:
    `<span>${payload.newsPending?"Chargement des titres…":"Aucun titre disponible"}</span>`}
    <button class="book-link" data-page="portfolio">${b.alerts.length?`<b>${b.alerts.length} alerte(s)</b> · `:""}
    ${b.lines.length||book.cash?`Portefeuille ${money(b.total)} ${tinted(b.pnl,percent(b.pct))}`:"+ Portefeuille"}</button></div>`;
}
const normalizeWords=s=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g," ").trim();
function relatedArticles(article,lines){
  const words=" "+normalizeWords(article.title)+" ";
  return lines.some(l=>{
    if(l.type==="Obligations"&&["Taux","BCE","Fed"].includes(article.topic))return true;
    const terms=[l.name,l.r?.key,l.r?.symbol];
    if(l.r?.key==="ETH")terms.push("Ethereum");
    if(l.r?.group==="etf")terms.push(l.name.replace(/^(Amundi|Invesco|SPDR|BNP Easy|Vanguard) /,""));
    return terms.filter(Boolean).some(t=>{
      const token=normalizeWords(t);
      return token.length>=3&&words.includes(" "+token+" ");
    });
  });
}
function newsList(compact=false,related=false){
  const lines=markedBook().lines;
  const topic=related?"Portefeuille":compact?"Tous":deskState.news;
  const query=compact?"":normalizeWords(deskState.query);
  const items=(payload.news||[]).filter(a=>(topic==="Tous"||topic===a.topic||
    (topic==="Portefeuille"&&relatedArticles(a,lines)))&&normalizeWords(a.title+" "+a.source).includes(query));
  const failures=Object.keys(payload.newsErrors||{});
  const html=items.slice(0,compact?5:150).map(a=>`<article>
    <div><time>${parisTime(a.time)}</time> <b>${esc(a.topic)}</b> · ${esc(a.source)}${a.cached?" · en cache":""}</div>
    ${articleLink(a)}</article>`).join("");
  return `<section class="news-list ${compact?"compact":""}">${html||`<div class="silent">${payload.newsPending?"Chargement des sources…":
    topic==="Portefeuille"?"Aucun titre lié à tes positions dans les flux reçus.":"Aucun titre pour cette sélection."}</div>`}</section>
    ${!compact&&failures.length?`<p class="note warn">Flux indisponibles · ${failures.map(esc).join(", ")}. Les titres en cache restent datés.</p>`:""}`;
}
function movers(){
  const pool=deskState.movers==="Favoris"?groupRows("favorites"):groupRows({Actions:"stocks",Indices:"indices",ETF:"etf"}[deskState.movers]);
  const data=pool.filter(r=>!r.error&&!r.stale&&!r.archived).map(r=>[r,Metrics.performance(r,deskState.horizon)])
    .filter(([,v])=>v!=null).sort((a,b)=>b[1]-a[1]);
  const max=Math.max(.001,...data.map(([,v])=>Math.abs(v)));
  const list=(items,label)=>`<div class="movers"><h3>${label}</h3>${items.map(([r,v])=>`<button data-open="${r.key}">
    <b>${r.key}</b><span>${r.name}</span><i class="${color(v)}" style="--pct:${100*Math.abs(v)/max}%"></i>
    ${performanceCell(r,deskState.horizon)}</button>`).join("")||'<p class="silent">Aucune variation</p>'}</div>`;
  return panel("Palmarès",`<small>${data.length}/${pool.length} cours</small>`,
    `<div class="bar">${switcher("movers",["Actions","ETF","Indices","Favoris"])}</div>
    <div class="bar">${switcher("horizon",horizons)}</div>
    ${data.length?list(data.filter(x=>x[1]>0).slice(0,5),"Hausses")+list(data.filter(x=>x[1]<0).reverse().slice(0,5),"Baisses"):
    '<p class="silent">Pas de cours comparables sur cette période.</p>'}
    <p class="note">Variation en devise de cotation. Les données en erreur ou anciennes sont exclues.${deskState.horizon==="24 h"?" Deux bougies récentes espacées de 24 h sont nécessaires.":""}</p>`);
}
function newsPage(){
  return `<div class="news-layout">${panel("Fil d’actualité",'<small>Heure de Paris · 5 min</small>',
    `<div class="bar">${switcher("news",["Tous","Marchés","Entreprises","Taux","Économie","BCE","Fed","Portefeuille"])}</div>
    <form class="news-query" id="news-query"><input name="query" type="search" maxlength="80" placeholder="Filtrer les titres et sources" aria-label="Filtrer les titres et sources" value="${esc(deskState.query)}">
    <button type="submit">Rechercher</button>${deskState.query?'<button type="button" data-action="clear-query">Effacer</button>':""}</form>
    ${deskState.news==="Portefeuille"?'<p class="note">Repérage par nom ou symbole dans les titres. Les obligations incluent les flux taux et banques centrales. Couverture partielle.</p>':""}
    ${newsList()}<p class="note">Google Actualités, BCE et Fed · Titres externes, publication parfois différée.
    <a target="_blank" rel="noopener noreferrer" href="https://www.ecb.europa.eu/press/html/index.fr.html">BCE ↗</a>
    <a target="_blank" rel="noopener noreferrer" href="https://www.federalreserve.gov/newsevents/pressreleases.htm">Fed ↗</a></p>`)}
    <aside>${movers()}${panel("Taux · repères",expand("rates"),
      table(["DE10M","FR10M","IT10M","US10M"].map(at),["name","yield","bp","date"])+foot("Pente US 10 ans − 2 ans",slope("US10","US2")))}</aside></div>`;
}

function allocation(title,values,total){
  const items=Object.entries(values).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  return panel(title,"",total?`<div class="alloc">${items.map(([name,v])=>`<div>
    <span>${esc(name)}</span><i><em style="width:${100*v/total}%"></em></i>
    <b>${num(100*v/total,1)} %</b><small>${money(v)}</small></div>`).join("")}</div>`:
    '<p class="silent">Ventilation après valorisation complète.</p>');
}
function holdings(b){
  if(!b.lines.length)return `<div class="onboarding"><h3>Ajoute ta première position</h3>
    <p>Choisis un titre du catalogue ou saisis un cours manuel. Renseigne ton coût total en euros pour suivre le gain latent.</p>
    <button class="primary" data-action="buy">+ Ajouter une position</button></div>`;
  return `<div class="scroll"><table class="holdings"><thead><tr>${["Position","Qté / nominal","Dernier","Valorisation","Poids","P&L latent","Perf.","Séance¹","24 h¹","Seuils",""].map(x=>`<th>${x}</th>`).join("")}</tr></thead>
  <tbody>${b.lines.map((l,i)=>`<tr>
    <td>${l.r?`<button class="symbol" data-open="${l.r.key}">${l.r.key} ${icon("arrow",11)}</button>`:`<b>${esc(l.name)}</b>`}
    <small>${l.r?l.r.name:l.type+" · manuel"}</small></td>
    <td>${l.p.qty.toLocaleString("fr-FR",{maximumFractionDigits:8})}
      <small>${l.p.kind==="bond"?`DV01 ${money(l.dv01)}`:"PRU "+money(l.p.cost/l.p.qty)}</small></td>
    <td>${num(l.mark,l.r?.precision??3)} ${l.unit}
      <small class="${l.stale?"warn":""}">${l.stale?"! ":""}${dateLabel(l.day)}</small></td>
    <td>${money(l.value)}<small ${l.fxDay?`title="1 EUR = ${l.rate} ${l.currency} · ${dateLabel(l.fxDay)}"`:""}>${l.value==null?
      (l.mark==null?"Cours absent":"Change absent"):l.fxDay?"FX · "+dateLabel(l.fxDay):"Coût "+money(l.p.cost)}</small></td>
    <td>${percent(l.weight,false)}</td><td>${tinted(l.pnl,money(l.pnl,true))}</td>
    <td>${tinted(l.pnl,percent(l.pnl==null?null:100*l.pnl/l.p.cost))}</td>
    <td>${tinted(l.session,money(l.session,true))}</td><td>${tinted(l.move24,money(l.move24,true))}</td>
    <td class="${l.alert?"warn":""}">${l.alert||[l.p.low!=null?"≤ "+l.p.low:"",l.p.high!=null?"≥ "+l.p.high:""].filter(Boolean).join(" / ")||"—"}</td>
    <td><button class="link" data-edit="${i}">Modifier</button></td></tr>`).join("")}</tbody></table></div>
    <p class="note">¹ Impact en euros à quantités et change constants, hors transactions. Le P&L latent compare la valeur au coût d’achat saisi. Hors coupons et dividendes. Les seuils sont vérifiés à l’écran à chaque mise à jour.</p>`;
}
function portfolioPage(){
  const b=markedBook(), kpi=(title,v,sub,cls="")=>`<div><small>${title}</small><strong class="${cls}">${v}</strong><small>${sub}</small></div>`;
  const shock=Number(deskState.shock), hasBonds=b.lines.some(l=>l.type==="Obligations");
  return `<div class="portfolio">
    <div class="panel book-head"><div><h2>Mon portefeuille</h2><small>EUR · Stockage local sur ce navigateur</small></div>
    <div class="bar"><button class="link" data-action="backup">Sauvegarder</button><button class="link" data-action="restore">Importer</button>
    <button class="chip" data-action="cash">Liquidités</button><button data-action="buy" class="primary">+ Position</button></div></div>
    ${bookWarning?`<p class="note warn">${esc(bookWarning)}</p>`:""}
    ${b.missing?`<p class="note warn">${b.missing} ligne(s) sans cours ou change. Valorisation globale, poids et résultat total suspendus.</p>`:""}
    ${b.stale?`<p class="note warn">${b.stale} ligne(s) avec un cours ou un change ancien ou en cache. Vérifie les dates avant utilisation.</p>`:""}
    ${b.alerts.length?`<div class="threshold">${b.alerts.map(l=>`<button data-edit="${b.lines.indexOf(l)}">● ${esc(l.name)} · ${l.alert} · ${num(l.mark)} ${l.unit}</button>`).join("")}</div>`:""}
    <div class="panel kpi">${kpi("Valorisation",money(b.total),b.lines.length+" position(s)")}
    ${kpi("P&L latent",money(b.pnl,true),percent(b.pct)+" · hors cash",color(b.pnl))}
    ${kpi("Impact 24 h¹",money(b.move24,true),b.coverage+"/"+b.lines.length+" lignes couvertes",color(b.move24))}
    ${kpi("Liquidités",money(book.cash),b.total?percent(100*book.cash/b.total,false)+" du total":"Solde en euros")}
    ${kpi("DV01 obligataire",hasBonds?money(b.dv01):"—","Obligations saisies · €/pb")}</div>
    ${panel("Positions",'<button data-action="export">Exporter CSV ↓</button>',holdings(b))}
    <div class="allocation-grid">${allocation("Allocation",b.exposure.type,b.total)}
    ${allocation("Devises de cotation",b.exposure.currency,b.total)}
    ${panel("Stress obligataire",'<button data-action="risk">Fixed Income ↗</button>',
      `<div class="bar">${switcher("shock",[-100,-50,25,50,100].map(String))} <small>pb</small></div>
      ${hasBonds?`<div class="shock">${tinted(-shock*b.dv01,money(-shock*b.dv01,true))}<small>Choc parallèle de ${num(shock,0,true)} pb</small></div>`:
        '<p class="silent">Saisis une obligation et sa duration modifiée.</p>'}
      <p class="note">Approximation linéaire sur les obligations en direct. Hors ETF, convexité et variations de spread.</p>`)}</div>
    ${panel("Actualités liées",'<button data-action="related">Voir le fil →</button>',newsList(true,true))}
    <p class="note">Suivi indicatif · Les modifications changent les positions actuelles sans enregistrer de transactions ni ajuster les liquidités. Exporte une sauvegarde JSON pour changer d’appareil.</p>
  </div>`;
}
const field=(label,key,v="",opts="")=>`<label>${label}<input name="${key}" type="number" step="any" min="0" value="${esc(v)}" ${opts}></label>`;
function handleForm(submit){
  const form=modal.querySelector("form");
  form.onsubmit=async e=>{
    e.preventDefault();
    try{
      const data=new FormData(form);
      const next=await submit(data);
      if(!modal.open||!modal.contains(form))return;
      saveBook(next);
      modal.close();
      state.page="portfolio";
      state.sort=null;
      render(true);
    }catch(error){form.querySelector("output").textContent=error.message;}
  };
  fit();
}
const actions=(label,extra="")=>`<output role="alert"></output><div class="form-actions">${extra}
  <button type="button" class="link" data-action="close">Annuler</button><button type="submit" class="primary">${label}</button></div>`;
function editPosition(i=-1,selected=""){
  const p=book.positions[i]||{}, initial=p.kind||"listed";
  showDialog(i<0?"Ajouter une position":"Modifier la position",`<form class="editor">
    <label>Type de position<select name="kind"><option value="listed">Action, ETF ou crypto du catalogue</option>
      <option value="bond">Obligation en EUR · prix manuel</option><option value="manual">Autre titre en EUR · prix manuel</option></select></label>
    <div id="position-fields"></div>${actions("Enregistrer",i<0?"":`<button type="button" class="down" data-remove="${i}">Supprimer</button>`)}
  </form>`);
  const kind=modal.querySelector('[name="kind"]');
  kind.value=initial;
  function refreshFields(){
    const listed=kind.value==="listed", bond=kind.value==="bond", old=kind.value===initial?p:{};
    const options=rows.filter(Metrics.tradable).sort((a,b)=>a.key.localeCompare(b.key))
      .map(r=>`<option value="${r.key}" ${r.key===(old.key||selected)?"selected":""}>${r.key} · ${r.name} (${r.unit})</option>`).join("");
    $("#position-fields").innerHTML=`${listed?`<label>Titre<select name="key" required><option value="">Choisir un titre</option>${options}</select></label>`:
      `<label>Nom ou ISIN<input required maxlength="60" name="name" value="${esc(old.name)}"></label>`}
      <div class="form-grid">${field(bond?"Nominal (€)":"Quantité","qty",old.qty,"required")}
        ${field("Coût total d’achat (€)","cost",old.cost,"required")}
        ${listed?"":field(bond?"Prix pour 100, coupon couru inclus":"Cours unitaire (€)","mark",old.mark,"required")+
        `<label>Date du cours<input type="date" name="day" required max="${shortDate()}" value="${esc(old.day||shortDate())}"></label>`}
        ${bond?field("Duration modifiée (ans)","duration",old.duration,'required max="100"'):""}
      </div>
      <p class="hint">${bond?"Saisis le coût d’achat coupon couru inclus et le prix actuel pour 100 de nominal.":"Indique le montant investi en euros, frais inclus."} Les liquidités restent inchangées.</p>
      <div class="form-grid">${field("Seuil bas facultatif","low",old.low)}${field("Seuil haut facultatif","high",old.high)}</div>
      <p class="hint">Seuils exprimés ${bond?"pour 100 de nominal":listed?"en unité de cotation du titre":"en euros par titre"}. Alerte visuelle sur la page ouverte.</p>`;
    fit();
  }
  kind.onchange=refreshFields;
  refreshFields();
  handleForm(data=>{
    const v=name=>data.get(name), num=name=>v(name)?Number(v(name)):null;
    const pos={kind:v("kind"),qty:num("qty"),cost:num("cost"),low:num("low"),high:num("high")};
    if(pos.kind==="listed")pos.key=v("key");
    else Object.assign(pos,{name:v("name").trim(),mark:num("mark"),day:v("day"),duration:num("duration")});
    const positions=book.positions.slice();
    positions[i<0?positions.length:i]=pos;
    return {...book,positions};
  });
}
function editCash(){
  showDialog("Liquidités",`<form class="editor">${field("Solde en euros","cash",book.cash,"required")}
    ${actions("Enregistrer")}</form>`);
  handleForm(data=>({...book,cash:Number(data.get("cash"))}));
}
function removePosition(i){
  modal.close();
  showDialog("Supprimer cette position ?",`<form class="editor"><p>${esc(markedBook().lines[i].name)} · Cette action ne modifie pas les liquidités.</p>${actions("Supprimer")}</form>`);
  handleForm(()=>({...book,positions:book.positions.filter((_,index)=>index!==i)}));
}
function restoreBook(){
  showDialog("Restaurer une sauvegarde",`<form class="editor"><label>Fichier JSON Finance Board
    <input type="file" name="json" accept=".json" required></label>
    <p>La sauvegarde remplacera toutes les positions et le solde de ce navigateur.</p>${actions("Remplacer")}</form>`);
  handleForm(async data=>{
    const file=data.get("json");
    if(file.size>500000)throw Error("Fichier trop volumineux.");
    try{return JSON.parse(await file.text());}catch{throw Error("Fichier JSON illisible.");}
  });
}
function bookCsv(){
  return [["Nom","Code","Classe","Quantité ou nominal","Coût EUR","Cours","Unité","Date","Change par EUR","Date change",
    "Valeur EUR","Poids %","P&L latent EUR","Effet séance EUR","Effet 24h EUR","DV01 EUR","Seuil bas","Seuil haut","Statut"],
    ...markedBook().lines.map(l=>[l.name,l.r?.key,l.type,l.p.qty,l.p.cost,l.mark,l.unit,l.day,l.rate,l.fxDay,
      l.value,l.weight,l.pnl,l.session,l.move24,l.dv01,l.p.low,l.p.high,l.value==null?"Incomplet":l.stale?"Ancien / cache":l.alert||""]),
    ["Liquidités","","Liquidités",1,book.cash,book.cash,"EUR","",1,"",book.cash]];
}
