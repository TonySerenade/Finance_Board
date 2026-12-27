"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const metrics=require("../terminal/metrics.js");
const now=Date.parse("2026-03-10T17:10:00Z");
const rolling={start:"2026-03-09T17:00:00Z",end:"2026-03-10T17:00:00Z",before:100,after:110,pct:10};
const stock={source:"Yahoo Finance",unit:"USD",group:"stocks",rolling,
  points:[["2025-12-31",80],["2026-02-06",96],["2026-03-03",100],["2026-03-09",105],["2026-03-10",112]]};
const rows={A:stock,EURUSD:{points:[["2026-03-10",1.25]]},EURGBP:{points:[["2026-03-10",.8]]},
  B:{group:"stocks",unit:"GBp",points:[["2026-03-10",800]]},
  E:{group:"etf",unit:"EUR",points:[["2026-03-10",50]]}};
const position={kind:"listed",key:"A",qty:10,cost:800,high:110};
const bond={kind:"bond",name:"B",qty:10000,cost:9800,mark:99,day:"2026-03-10",duration:6.5};
const book={version:1,cash:100,positions:[position,bond]};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+" differs from "+b);

test("24h, daily and calendar periods have distinct bases",()=>{
  close(metrics.performance(stock,"24 h",now),10);
  close(metrics.performance(stock,"Séance",now),100*(112/105-1));
  close(metrics.performance(stock,"7 j",now),12);
  close(metrics.performance(stock,"30 j",now),100*(112/96-1));
  close(metrics.performance(stock,"YTD",now),40);
  assert.equal(metrics.rolling(stock,now+3600000),null);
  assert.equal(metrics.performance({...stock,rolling:null},"24 h",now),null);
  assert.equal(metrics.performance({...stock,source:"FRED"},"7 j",now),null);
  assert.equal(metrics.performance({...stock,points:stock.points.slice(2)},"30 j",now),null);
});
test("EUR translation, holding P&L, bond notional, weights, cash and coverage",()=>{
  const b=metrics.portfolio(metrics.validate(book,rows),rows,now);
  close(b.total,10896);
  close(b.cost,10600);
  close(b.pnl,196);
  close(b.pct,196/10600*100);
  close(b.lines[0].session,56);
  close(b.dv01,6.435);
  close(b.move24,80);
  assert.equal(b.coverage,1);
  assert.equal(b.lines[1].move24,null);
  close(b.lines[0].weight,896/10896*100);
  close(b.exposure.currency.EUR,10000);
  close(b.exposure.currency.USD,896);
  assert.equal(b.alerts[0].alert,"Seuil haut");
});
test("UK pence normalized and euros not converted twice",()=>{
  const b=metrics.portfolio({...book,positions:[{...position,key:"B"},{...position,key:"E"}]},rows,now);
  close(b.total,700);
  close(b.exposure.currency.GBP,100);
  close(b.exposure.type.ETF,500);
});
test("missing and stale quotes do not create false totals or alerts",()=>{
  const b=metrics.portfolio(book,{A:stock},now);
  assert.equal(b.total,null);
  assert.equal(b.lines[1].weight,null);
  assert.equal(b.pnl,null);
  assert.equal(b.move24,null);
  const old=metrics.portfolio(book,{...rows,A:{...stock,stale:true}},now);
  assert.equal(old.alerts.length,0);
  assert.equal(old.stale,1);
  assert.equal(old.coverage,0);
});
test("reject invalid backups and duplicate positions",()=>{
  for(const p of [{...position,qty:0},{...position,key:"__proto__"},{...bond,duration:-1},
      {...bond,day:"2020-02-30"},{...position,cost:NaN},{...position,low:120}]){
    assert.throws(()=>metrics.validate({...book,positions:[p]},rows));
  }
  assert.throws(()=>metrics.validate({...book,positions:[position,position]},rows));
  assert.throws(()=>metrics.validate({...book,cash:-1},rows));
});
