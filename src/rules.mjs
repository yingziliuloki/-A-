export const defaults={years:3,discount:10,deep:20,ytd:30,peak:100,minProfit:0,minCore:0,minGrowth:-20,minCash:0,maxDebt:60,star:false,gem:false,periods:[['02-01','04-30'],['07-01','08-10'],['11-01','12-10']]};
export const labels={years:'滚动上市自然年数',discount:'破发下限 %',deep:'深度破发 %',ytd:'年内涨幅上限 %',peak:'上市以来涨幅上限 %',minProfit:'归母净利润下限（元，须大于）',minCore:'扣非净利润下限（元，须大于）',minGrowth:'净利润同比下限 %',minCash:'经营现金流下限（元，须大于）',maxDebt:'资产负债率上限 %'};
export function validSettings(r) {
 if(!r||Object.keys(labels).some(k=>!Number.isFinite(r[k]))||!Number.isInteger(r.years)||r.years<1||r.years>100||r.discount<0||r.deep<r.discount||r.deep>100||r.maxDebt<0||typeof r.star!=='boolean'||typeof r.gem!=='boolean'||!Array.isArray(r.periods)||r.periods.length!==3)return false;
 let previous='';
 return r.periods.every(p=>{if(!Array.isArray(p)||p.length!==2||p.some(d=>!/^\d\d-\d\d$/.test(d)||isNaN(Date.parse('2025-'+d))||new Date('2025-'+d).toISOString().slice(5,10)!==d)||p[0]>p[1]||p[0]<=previous)return false; previous=p[1];return true});
}
export function periodState(r,date) {
 const y=Number(date.slice(0,4)), spans=[y,y+1].flatMap(year=>r.periods.map(([a,b],i)=>({name:'第'+['一','二','三'][i]+'阶段',start:year+'-'+a,end:year+'-'+b})));
 const current=spans.find(p=>p.start<=date&&date<=p.end), next=spans.find(p=>p.start>date);
 const diff=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
 return {current,next,until:diff(next.start,date),left:current?diff(current.end,date):null};
}
export function allowed(s,r) {return ['SH','SZ'].includes(s.exchange)&&s.kind==='A股'&&s.province==='浙江'&&!/ST|退市|^退|退$/i.test(s.name)&&['主板','创业板','科创板'].includes(s.board)&&!(s.board==='科创板'&&!r.star)&&!(s.board==='创业板'&&!r.gem)}
export function adjustedMetrics(s,factors) {
 const rows=s.history||[], last=rows.at(-1);
 if(!last||!s.issue||!factors||!Number.isFinite(factors[s.listed])||factors[s.listed]<=0||rows.some(row=>!Number.isFinite(factors[row[0]])||factors[row[0]]<=0))return {};
 const scale=factors[last[0]], comp=s.issue*factors[s.listed]/scale;
 const series=rows.map(x=>({d:x[0],c:x[2]*factors[x[0]]/scale,h:x[3]*factors[x[0]]/scale,l:x[4]*factors[x[0]]/scale}));
 const recent=series.at(-1), startYear=series.filter(x=>x.d.slice(0,4)<recent.d.slice(0,4)).at(-1);
 const complete=series[0].d===s.listed, high=Math.max(...series.map(x=>x.h)), low=Math.min(...series.map(x=>x.l));
 const pct=(x,y)=>100*(x/y-1), base=startYear?.c || (complete&&s.listed.slice(0,4)===recent.d.slice(0,4)?series[0].c:null);
 return {comparable:comp,discount:100*(1-recent.c/comp),ytd:base?pct(recent.c,base):null,peak:complete?pct(high,series[0].c):null,high:complete?high:null,low:complete?low:null,drawdown:complete?100*(1-recent.c/high):null,returns:Object.fromEntries([5,10,20,60,120,250].map(n=>[n,series.length>n?pct(recent.c,series.at(-1-n).c):null]))};
}
export function evaluate(s,r,date,expectedClose,ev={}) {
 const m=s.metrics||adjustedMetrics(s,s.factors),checks=[];
 const check=(k,v,ok)=>checks.push({k,v:v??null,ok:v==null?null:!!ok});
 const fresh=s.date===expectedClose&&!!expectedClose, p=periodState(r,date), end=(p.current||p.next).end;
 check('沪深 A 股及板块权限',s.board,allowed(s,r));check('浙江注册地',s.province,s.province==='浙江');
 check('滚动上市年度',s.listed,Number(s.listed.slice(0,4))>=Number(date.slice(0,4))-r.years+1);
 check('最新已收盘交易日',fresh?s.date:null,fresh);
 check('可比发行价破发幅度 %',m.discount,m.discount>=r.discount);check('年内涨幅 %',m.ytd,m.ytd<=r.ytd);check('历史最大涨幅 %',m.peak,m.peak<=r.peak);
 const cutoff=date.slice(0,4)+(date.slice(5)>='10-31'?'-09-30':date.slice(5)>='08-31'?'-06-30':date.slice(5)>='04-30'?'-03-31':'-01-01');
 const minReport=cutoff.endsWith('01-01')?(Number(date.slice(0,4))-1)+'-09-30':cutoff;
 check('财报时效',s.report>=minReport&&s.disclosed<=date?s.report:null,true);
 check('归母净利润',s.earnings,s.earnings>r.minProfit);check('扣非净利润',s.adjustedEarnings,s.adjustedEarnings>r.minCore);check('归母净利润同比 %',s.growth,s.growth>=r.minGrowth);check('经营现金流净额',s.cash,s.cash>r.minCash);check('资产负债率 %',s.debt,s.debt<=r.maxDebt);
 const verified=ev.checked===date&&/^https:\/\//.test(ev.source||'');
 check('实施中减持计划',verified&&typeof ev.reducing==='boolean'?(ev.reducing?'有':'无'):null,!ev.reducing);
 check('目标周期解禁已核查',verified&&ev.unlockThrough>=end?ev.unlockThrough:null,true);
 const state=!allowed(s,r)?'不符合交易权限':checks.some(c=>c.ok===false)?'部分条件不通过':checks.some(c=>c.ok===null)?'数据待核实':'全部条件通过';
 return {m,checks,state,deep:fresh&&Number.isFinite(m.discount)&&m.discount>=r.deep};
}
