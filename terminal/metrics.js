"use strict";

// Pure calculations. A missing mark never becomes zero in an aggregate.
const Metrics=(()=>{
  const last=r=>r?.points.at(-1), DAY=86400000;
  const finite=x=>Number.isFinite(x)&&Math.abs(x)<=1e13;
  const positive=x=>finite(x)&&x>0;
  const tradable=r=>["stocks","etf","crypto"].includes(r?.group);
  const ccy=r=>r.unit==="GBp"?"GBP":r.unit;
  const rolling=(r,now=Date.now())=>{
    const v=r?.rolling;
    if(!v||r.rollingError||!Number.isFinite(v.pct))return null;
    const age=now-Date.parse(v.end);
    return age>=0&&age<=45*60000&&Date.parse(v.end)-Date.parse(v.start)===DAY?v.pct:null;
  };
  function performance(r,horizon,now=Date.now()){
    if(r?.source!=="Yahoo Finance")return null;
    if(horizon==="24 h")return rolling(r,now);
    if(!last(r))return null;
    const [day,mark]=last(r);
    const target=horizon==="YTD"?Date.UTC(Number(day.slice(0,4)),0,0):
      Date.parse(day)-(horizon==="7 j"?7:30)*DAY;
    const before=horizon==="Séance"?r.points.at(-2):
      [...r.points].reverse().find(p=>Date.parse(p[0])<=target);
    if(!before||before[1]<=0||(horizon!=="Séance"&&target-Date.parse(before[0])>7*DAY))return null;
    return (mark/before[1]-1)*100;
  }
  function validate(book,byKey){
    if(book?.version!==1||!Array.isArray(book.positions)||book.positions.length>300||
        !finite(book.cash)||book.cash<0)throw Error("Solde ou format de sauvegarde invalide.");
    const keys=new Set();
    for(const p of book.positions){
      if(!p||!positive(p.qty)||!positive(p.cost)||!["listed","manual","bond"].includes(p.kind))
        throw Error("Quantité et coût total doivent être positifs.");
      if(p.kind==="listed"){
        if(typeof p.key!=="string"||!Object.hasOwn(byKey,p.key)||!tradable(byKey[p.key]))
          throw Error("Sélectionne un titre coté du catalogue.");
        if(keys.has(p.key))throw Error("Ce titre existe déjà. Modifie sa quantité et son coût total.");
        keys.add(p.key);
      }else{
        if(typeof p.name!=="string"||!p.name.trim()||p.name.length>60||!positive(p.mark)||
            typeof p.day!=="string"||!/^\d{4}-\d\d-\d\d$/.test(p.day)||
            !Number.isFinite(Date.parse(p.day))||p.day>new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Paris"})||
            new Date(p.day).toISOString().slice(0,10)!==p.day)
          throw Error("Vérifie le nom, le prix et la date du relevé.");
        if(p.kind==="bond"&&(!finite(p.duration)||p.duration<0||p.duration>100))
          throw Error("Duration modifiée attendue entre 0 et 100 ans.");
      }
      for(const v of [p.low,p.high])if(v!=null&&!positive(v))throw Error("Seuil de cours invalide.");
      if(p.low!=null&&p.high!=null&&p.high<=p.low)throw Error("Le seuil haut doit dépasser le seuil bas.");
    }
    return book;
  }
  function markPosition(p,byKey,now){
    const listed=p.kind==="listed", r=listed?byKey[p.key]:null;
    const unit=r?.unit||(p.kind==="bond"?"%":"EUR");
    const currency=r?ccy(r):"EUR";
    const fx=currency==="EUR"?null:byKey["EUR"+currency];
    const rate=currency==="EUR"?1:last(fx)?.[1];
    const mark=listed?last(r)?.[1]:p.mark, day=listed?last(r)?.[0]:p.day;
    const dated=d=>d&&now-Date.parse(d)>5*DAY;
    const stale=!!(r?.error||fx?.error||r?.stale||fx?.stale||dated(day)||dated(last(fx)?.[0]));
    const divisor=p.kind==="bond"||unit==="GBp"?100:1;
    const value=positive(rate)&&positive(mark)?p.qty*mark/divisor/rate:null;
    const pnl=value==null?null:value-p.cost;
    const daily=r?.points.at(-2)?.[1];
    const session=value!=null&&positive(daily)?p.qty*(mark-daily)/divisor/rate:null;
    const rollingMove=rolling(r,now);
    const move24=rollingMove!=null&&value!=null&&!stale?
      p.qty*(r.rolling.after-r.rolling.before)/divisor/rate:null;
    const alert=mark==null||stale?null:p.low!=null&&mark<=p.low?"Seuil bas":p.high!=null&&mark>=p.high?"Seuil haut":null;
    const dv01=p.kind==="bond"?value*p.duration/10000:0;
    return {p,r,name:r?.name||p.name,type:p.kind==="bond"?"Obligations":p.kind==="manual"?"Autres":r?.group==="etf"?"ETF":r?.group==="crypto"?"Crypto":"Actions",
      unit,currency,rate,fxDay:last(fx)?.[0],value,pnl,session,move24,dv01,stale,day,mark,alert};
  }
  function portfolio(book,byKey,now=Date.now()){
    const lines=book.positions.map(p=>markPosition(p,byKey,now));
    const sum=f=>lines.reduce((acc,l)=>acc+f(l),0);
    const missing=lines.filter(l=>l.value==null).length;
    const total=missing?null:book.cash+sum(l=>l.value);
    const cost=sum(l=>l.p.cost);
    const pnl=missing||!lines.length?null:sum(l=>l.pnl);
    const covered=lines.filter(l=>l.move24!=null);
    const move24=covered.length?covered.reduce((a,l)=>a+l.move24,0):null;
    const exposure={type:{"Liquidités":book.cash},currency:{EUR:book.cash}};
    for(const l of lines){
      l.weight=total?100*l.value/total:null;
      if(total)for(const k of Object.keys(exposure))exposure[k][l[k]]=(exposure[k][l[k]]||0)+l.value;
    }
    return {lines,missing,stale:lines.filter(l=>l.stale).length,total,cost,pnl,
      pct:cost&&pnl!=null?pnl/cost*100:null,move24,coverage:covered.length,
      dv01:sum(l=>l.dv01),exposure,alerts:lines.filter(l=>l.alert)};
  }
  return {tradable,rolling,performance,portfolio,validate};
})();
if(typeof module!=="undefined")module.exports=Metrics;
