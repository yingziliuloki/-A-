import {catalogPage,calendar,observation,announcements,shanghai} from './market.mjs';
import {defaults,validSettings,evaluate,adjustedMetrics,allowed,periodState} from './rules.mjs';
import {writerHash} from './verifier.mjs';
import {unlockView} from './unlocks.mjs';
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const stmt=(db,q,...a)=>db.prepare(q).bind(...a);
const all=async(db,q,...a)=>(await stmt(db,q,...a).all()).results;
const first=(db,q,...a)=>stmt(db,q,...a).first();
const put=(db,k,v)=>stmt(db,'INSERT INTO kv(k,value) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value',k,JSON.stringify(v));
const get=async(db,k)=>JSON.parse((await first(db,'SELECT value FROM kv WHERE k=?',k))?.value||'null');
const stamp=()=>new Date().toISOString();
const parse=v=>v?JSON.parse(v):null;
async function config(db){const r=await first(db,'SELECT * FROM rules ORDER BY version DESC LIMIT 1');return r?{version:r.version,...parse(r.value)}:{version:0,...defaults}}
export async function catalog(db,c) {
 if(!c.stocks.length)throw Error('证券目录为空');
 const st=c.stocks.filter(s=>/^\d{6}$/.test(s.code)&&['SH','SZ'].includes(s.exchange)&&s.kind==='A股'&&s.province==='浙江'&&['主板','创业板','科创板'].includes(s.board)&&!(/ST|退市|^退|退$/i.test(s.name)));
 const statements=[stmt(db,'UPDATE company SET active=0'),...st.map(s=>stmt(db,'INSERT INTO company(code,meta,active) VALUES (?,?,1) ON CONFLICT(code) DO UPDATE SET meta=excluded.meta,active=1',s.code,JSON.stringify(s))),put(db,'catalog-date',c.date)];
 for(const [m,cal] of Object.entries(c.cal||{}))statements.push(put(db,'cal-'+m,cal));
 await db.batch(statements);
}
export async function saveStock(db,s){
 const {history,financialHistory,factors,news,unlocks,...brief}=s;
 if(!await first(db,'SELECT code FROM company WHERE code=? AND active=1',s.code))throw Error('股票不在已核验目录');
 brief.metrics=adjustedMetrics(s,factors);
 brief.events=(news||[]).filter(n=>/减持|解禁|限售股|业绩预亏|监管处罚|立案|风险警示/.test(n.title));
 brief.nextUnlock=unlocks?.map(u=>u.FREE_DATE.slice(0,10)).sort()[0]||null;
 await stmt(db,`INSERT INTO obs(code,brief,detail) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET brief=excluded.brief,detail=excluded.detail
   WHERE COALESCE(json_extract(excluded.brief,'$.date'),'') >= COALESCE(json_extract(obs.brief,'$.date'),'')
   AND COALESCE(julianday(json_extract(excluded.brief,'$.collected')),0) >= COALESCE(julianday(json_extract(obs.brief,'$.collected')),0)`,s.code,JSON.stringify(brief),JSON.stringify({history,financialHistory,factors,news,unlocks})).run();
}
const publicReportKinds=['隔夜公告','盘前摘要','午盘行情','收盘行情','增量日报','完整周报','月度报告','公告财报','上线核验'];
const publicReportClause='kind IN ('+publicReportKinds.map(()=>'?').join(',')+')';
const marketFields=['code','name','exchange','board','province','industry','listed','date','close','report','disclosed','issue','cap','pe','earnings','adjustedEarnings','cash','debt','growth','nextUnlock','events','sources','warnings','collected'];
async function getState(db,readOnly=false){
 const date=shanghai(), now=new Date(Date.now()+28800000),month=date.slice(0,7),calendarRows=await all(db,"SELECT value FROM kv WHERE k LIKE 'cal-%' ORDER BY k DESC LIMIT 3");
 const days=Object.assign({},...calendarRows.map(r=>parse(r.value).days));
 const expectedClose=Object.keys(days).filter(d=>days[d]&&(d<date||(d===date&&now.getUTCHours()>=15))).sort().at(-1);
 const settings=await config(db), metaDay=await get(db,'catalog-date');
 const privateColumns=readOnly?'':'r.note,r.watch,';
 const input=await all(db,'SELECT c.code,c.meta,o.brief,'+privateColumns+'r.review FROM company c LEFT JOIN obs o USING(code) LEFT JOIN research r USING(code) WHERE c.active=1 ORDER BY c.code');
 let cloudQuotes=0;
 const stocks=input.map(row=>{
   const s={...parse(row.brief),...parse(row.meta)},ev=parse(row.review)||{};
   if(s.collector==='cloudflare'&&s.date===expectedClose)cloudQuotes++;
   const result=evaluate(s,settings,date,expectedClose,ev);
   if((!Object.hasOwn(days,date)||metaDay!==date)&&result.state==='全部条件通过')result.state='数据待核实';
   if(readOnly)return {...Object.fromEntries(marketFields.map(k=>[k,s[k]])),...result};
   return {...s,...result,watch:!!row.watch,note:row.note||'',review:ev};
 });
 const latest=stocks.map(s=>s.collected).filter(Boolean).sort((a,b)=>Date.parse(a)-Date.parse(b)).at(-1);
 const prior=await first(db,"SELECT rows FROM reports WHERE substr(id,1,10)<? ORDER BY at DESC LIMIT 1",date);
 const yesterday=prior?parse(prior.rows).filter(x=>x.state==='全部条件通过'):null;
 const passed=stocks.filter(x=>x.state==='全部条件通过'),changes=yesterday?{
   added:passed.filter(x=>!yesterday.some(y=>y.code===x.code)).length,
   removed:yesterday.filter(y=>!passed.some(x=>x.code===y.code)).length}:null;
 const cloudHeartbeat=await get(db,'collector-heartbeat');
 const summary={readOnly,date,changes,trade:days[date]??null,expectedClose,latest,metaDay,stocks,period:periodState(settings,date),cloudHeartbeat,cloudQuotes};
 const reportList='SELECT id,at,kind,version FROM reports';
 const newest=' ORDER BY at DESC LIMIT 100';
 if(readOnly)return {...summary,settings:{periods:settings.periods,version:settings.version},reports:await all(db,reportList+' WHERE '+publicReportClause+newest,...publicReportKinds)};
 const themes=await all(db,'SELECT theme.* FROM theme JOIN company USING(code) WHERE active=1');
 return {...summary,settings,themes:themes.filter(t=>stocks.some(s=>s.code===t.code&&allowed(s,settings))),reports:await all(db,reportList+newest),jobs:await all(db,'SELECT id,at,kind,state,cursor,message FROM jobs ORDER BY at DESC LIMIT 32'),notices:await all(db,'SELECT * FROM notice ORDER BY at DESC LIMIT 100')};
}
export async function report(db,kind,id){
 const s=await getState(db),at=stamp(), key=id||s.date+'/'+kind+'/v'+s.settings.version;
 const result=s.stocks.map(x=>({code:x.code,name:x.name,state:x.state,checks:x.checks,metrics:x.m,date:x.date,close:x.close,issue:x.issue,collected:x.collected,sources:x.sources}));
 const prior=await first(db,'SELECT rows FROM reports WHERE id<>? ORDER BY at DESC LIMIT 1',key);
 await stmt(db,'INSERT OR IGNORE INTO reports(id,at,kind,version,rows) VALUES(?,?,?,?,?)',key,at,kind,s.settings.version,JSON.stringify(result)).run();
 if(prior){
  const previous=new Map(parse(prior.rows).map(x=>[x.code,x]));
  for(const x of result){
   const old=previous.get(x.code);
   if(!old||old.state===x.state||x.state==='不符合交易权限')continue;
   await stmt(db,'INSERT OR IGNORE INTO notice(id,at,title) VALUES(?,?,?)',key+'/'+x.code,at,x.name+' · '+old.state+' → '+x.state).run();
  }
 }
 const p=s.period;const notifications=[];
 if([30,14,7,3,1].includes(p.until))notifications.push(p.next.name+'将在 '+p.until+' 天后开始，请复核持仓周期内的减持与解禁。');
 if([14,7,3,1].includes(p.left))notifications.push(p.current.name+'距结束还有 '+p.left+' 天，请复核本周期变化。');
 for(const msg of notifications)await stmt(db,'INSERT OR IGNORE INTO notice(id,at,title) VALUES(?,?,?)',s.date+msg,at,msg).run();
 return {report:key,count:result.length,pass:result.filter(x=>x.state==='全部条件通过').length};
}
const tasks=['隔夜公告','盘前摘要','午盘行情','收盘行情','增量日报','公告财报','完整周报','月度报告','手动刷新'];
async function tick(db,kind){
 if(!tasks.includes(kind))throw Error('任务名称无效');
 const date=shanghai(), id=date+'/'+kind, cal=await calendar(date.slice(0,7));
 await put(db,'cal-'+date.slice(0,7),cal).run();
 if(kind!=='公告财报'&&kind!=='手动刷新'&&kind!=='完整周报'&&!cal.days[date])return {more:false,state:'非交易日'};
 if(kind==='月度报告'&&Object.keys(cal.days).filter(d=>cal.days[d]).sort().at(-1)!==date)return {more:false,state:'非月末交易日'};
 const start=stamp(),lease=crypto.randomUUID();
 await stmt(db,"INSERT OR IGNORE INTO jobs(id,kind,at,state,message) VALUES(?,?,?,'等待','')",id,kind,start).run();
 const locked=await stmt(db,"UPDATE jobs SET lease=?,until_time=?,state='运行中' WHERE id=? AND state<>'完成' AND (until_time IS NULL OR until_time<?)",lease,Date.now()+120000,id,Date.now()).run();
 if(!locked.meta.changes){const j=await first(db,'SELECT state,message FROM jobs WHERE id=?',id);return {more:false,...j}}
 try{
   const job=await first(db,'SELECT cursor FROM jobs WHERE id=?',id);
   if(job.cursor===0 && (kind==='公告财报'||kind==='手动刷新'||!await get(db,'catalog-date'))){
     let cache=await get(db,'catalog-progress-'+id) || {i:0,page:1,stocks:[]};
     const ex=['SH','STAR','SZ'][cache.i], r=await catalogPage(ex,cache.page,Number(date.slice(0,4))-(await config(db)).years+1);
     cache.stocks.push(...r.items);if(r.next)cache.page++;else{cache.page=1;cache.i++}
     if(cache.i<3){await db.batch([put(db,'catalog-progress-'+id,cache),stmt(db,"UPDATE jobs SET lease=NULL,until_time=NULL,message='更新证券目录' WHERE id=? AND lease=?",id,lease)]);return {more:true}}
     await catalog(db,{date,cal:{},stocks:cache.stocks});
     await stmt(db,'DELETE FROM kv WHERE k=?','catalog-progress-'+id).run();
   }
   const stocks=await all(db,'SELECT meta FROM company WHERE active=1 ORDER BY code');
   if(!stocks.length)throw Error('缺少股票目录');
   const index=job.cursor, stock=parse(stocks[index]?.meta);
   if(stock){
     const obs=await observation(stock);if(!obs.date)throw Error(stock.code+' 已收盘日线不可用');
     if(['收盘行情','增量日报','完整周报','月度报告'].includes(kind)&&cal.days[date]&&obs.date!==date && new Date(Date.now()+28800000).getUTCHours()>=15)throw Error(stock.code+' 今日收盘未确认');
     obs.news=await announcements(stock);await saveStock(db,obs);
   }
   const done=index+1>=stocks.length;
   if(done)await report(db,kind,id);
   await stmt(db,'UPDATE jobs SET cursor=?,state=?,message=?,lease=NULL,until_time=NULL WHERE id=? AND lease=?',index+1,done?'完成':'等待',stock?.code||'',id,lease).run();
   return {more:!done,cursor:index+1,total:stocks.length};
 }catch(e){
   const message=String(e.message).slice(0,220);
   await db.batch([stmt(db,"UPDATE jobs SET state='待重试',message=?,lease=NULL,until_time=NULL WHERE id=? AND lease=?",message,id,lease),stmt(db,'INSERT OR IGNORE INTO notice(id,at,title) VALUES(?,?,?)',id+'/失败',start,kind+'更新异常 · '+message)]);
   throw e;
 }
}
async function digest(text){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')}
async function dispatch(request,env,access) {
 const url=new URL(request.url),path=url.pathname,db=env.DB;
 const user=access?access.user:request.headers.get('oai-authenticated-user-id');
 const proof=request.headers.get('x-research-writer');
 const machine=access?access.machine:!!proof&&await digest(proof)===writerHash;
 const readOnly=access?.viewer===true;
 if(readOnly && request.method!=='GET')return json({error:'此操作需要管理权限'},401);
 if(!user&&!machine&&!readOnly)return new Response('请使用网站所有者的 ChatGPT 账号登录。',{status:401});
 if(request.method==='POST'&&!machine&&(request.headers.get('origin')!==url.origin||!request.headers.get('content-type')?.includes('application/json')))return json({error:'来源校验失败'},403);
 if(request.method==='GET'){
   if(path==='/')return new Response(PAGE,{headers:{'content-type':'text/html;charset=utf-8','cache-control':'private, no-store','referrer-policy':'same-origin','x-content-type-options':'nosniff'}});
   if(path==='/api/state')return json(await getState(db,readOnly));
   if(path==='/api/unlocks'){
     const view=await unlockView(db,await config(db),url.searchParams);
     return view?json(view):json({error:'请选择 7、30、60 或 90 天'},400);
   }
   if(path==='/api/stock'){const r=await first(db,'SELECT detail FROM obs JOIN company USING(code) WHERE code=? AND active=1',url.searchParams.get('code'));return json(r?parse(r.detail):{},r?200:404)}
   if(path==='/api/history'){
     const sql='SELECT id,at,kind,version,rows FROM reports WHERE id=?', id=url.searchParams.get('id');
     const r=readOnly?await first(db,sql+' AND '+publicReportClause,id,...publicReportKinds):await first(db,sql,id);
     if(!r)return json({},404);
     const rows=parse(r.rows);
     return json({...r,rows:readOnly?rows.map(({code,name,date,close,state})=>({code,name,date,close,state})):rows});
   }
   return json({},404);
 }
 if(request.method!=='POST')return json({},405);
 const body=await request.json();
 if(path==='/api/ingest'&&machine){if(body.type==='catalog')await catalog(db,body.data);else if(body.type==='stock')await saveStock(db,body.data);else return json({},400);return json({ok:true})}
 if(path==='/api/tick')return json(await tick(db,body.kind||'手动刷新'));
 if(path==='/api/report')return json(await report(db,String(body.kind||'手动快照').slice(0,50)));
 if(path==='/api/settings'&&user){
   if(!validSettings(body))return json({error:'数值范围或观察窗口无效'},400);
   const current=await config(db);if(current.version!==body.version)return json({error:'规则已更新，请刷新后重新编辑'},409);
   const value=Object.fromEntries(Object.keys(defaults).map(k=>[k,body[k]]));
   const saved=await stmt(db,'INSERT INTO rules(at,value) SELECT ?,? WHERE (SELECT COALESCE(MAX(version),0) FROM rules)=?',stamp(),JSON.stringify(value),body.version).run();if(!saved.meta.changes)return json({error:'规则版本冲突'},409);
   return json(await report(db,'规则变更'));
 }
 if(path==='/api/research'&&user){
   if(!await first(db,'SELECT code FROM company WHERE code=? AND active=1',body.code))return json({},400);
   const s=await first(db,'SELECT meta FROM company WHERE code=?',body.code);
   if(body.watch&&!allowed(parse(s.meta),await config(db)))return json({error:'此板块尚未开启权限'},400);
   const review=body.review||{};if(review.source && !/^https:\/\//.test(review.source))return json({error:'证据需要 HTTPS 来源链接'},400);
   await stmt(db,'INSERT INTO research(code,note,watch,review) VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET note=excluded.note,watch=excluded.watch,review=excluded.review',body.code,String(body.note||'').slice(0,12000),body.watch?1:0,JSON.stringify(review)).run();return json({ok:true})
 }
 if(path==='/api/read'&&user){await stmt(db,'UPDATE notice SET seen=1 WHERE id=?',body.id).run();return json({ok:true})}
 if(path==='/api/theme'&&user){
   const meta=await first(db,'SELECT meta FROM company WHERE active=1 AND code=?',body.code);
   if(!meta||!allowed(parse(meta.meta),await config(db)))return json({error:'股票权限或上市状态不符'},400);
   if(!['民生涨价','突破性科技'].includes(body.topic))return json({error:'请选择专题'},400);
   if(body.remove){await stmt(db,'DELETE FROM theme WHERE code=? AND topic=?',body.code,body.topic).run();return json({ok:true})}
   if(!/^https:\/\//.test(body.source)||!Array.isArray(body.evidence)||body.evidence.length!==6||body.evidence.some(x=>typeof x!=='string'||!x.trim()||x.length>1800))return json({error:'请补全六项已核实依据及公告或权威来源'},400);
   await stmt(db,'INSERT INTO theme VALUES(?,?,?,?,?) ON CONFLICT(code,topic) DO UPDATE SET evidence=excluded.evidence,source=excluded.source,reviewed=excluded.reviewed',body.code,body.topic,JSON.stringify(body.evidence),body.source,stamp()).run();
   return json({ok:true})
 }
 return json({},404);
}
export default {async fetch(request,env){try{return await dispatch(request,env)}catch(e){return json({error:String(e.message).slice(0,240)},503)}}};
