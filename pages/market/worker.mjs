import {calendar,catalogPage,shanghai} from '../../src/market.mjs';
import {catalog,report,saveStock} from '../../src/server.mjs';
import {collectStock} from './observation.mjs';
import {syncUnlocks,unlockSlot} from '../../src/unlocks.mjs';
import {enqueueUnlockMetrics,saveUnlockMetrics} from './unlock-metrics.mjs';

const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
const rows=async(db,sql,...args)=>(await statement(db,sql,...args).all()).results;
const value=async(db,k)=>JSON.parse((await statement(db,'SELECT value FROM kv WHERE k=?',k).first())?.value||'null');
const setValue=(db,k,v)=>statement(db,'INSERT INTO kv(k,value) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value',k,JSON.stringify(v)).run();
const exchanges=['SH','STAR','SZ'];
const schedule=[['隔夜公告',510,540],['盘前摘要',540,600],['午盘行情',700,750],['收盘行情',930,1440],['公告财报',1200,1440]];
const timestamp=()=>new Date().toISOString();
const message=e=>String(e?.message||e).slice(0,180);

async function marketDays(db,date) {
  const months=[date.slice(0,7),new Date(Date.parse(date.slice(0,7)+'-01')-86400000).toISOString().slice(0,7)];
  const parts=await Promise.all(months.map(async month=>{
    const k='cal-'+month,old=await value(db,k);
    if(old?.days&&(month!==months[0]||Object.hasOwn(old.days,date)))return old.days;
    const cal=await calendar(month);
    await setValue(db,k,cal);return cal.days;
  }));
  return Object.assign({},...parts);
}

async function catalogBatch(env,scope,exchange) {
  const db=env.DB,[date,years]=scope.split('/');
  if(date!==shanghai()||await value(db,'cloud-catalog')===scope)return;
  const last=await statement(db,'SELECT page,more FROM cloud_catalog WHERE scope=? AND exchange=? ORDER BY page DESC LIMIT 1',scope,exchange).first();
  let page=(last?.page||0)+1,more=last?!!last.more:true;
  for(let i=0;more&&i<4;i++,page++){
    const data=await catalogPage(exchange,page,Number(date.slice(0,4))-Number(years)+1);
    await statement(db,'INSERT OR IGNORE INTO cloud_catalog VALUES(?,?,?,?,?)',scope,exchange,page,data.next?1:0,JSON.stringify(data.items)).run();
    more=data.next;
  }
  if(more){await env.WORK.send({type:'catalog',scope,exchange});return}
  const pages=await rows(db,'SELECT exchange,page,more,items FROM cloud_catalog WHERE scope=? ORDER BY exchange,page',scope);
  if(!exchanges.every(ex=>pages.some(p=>p.exchange===ex&&!p.more)))return;
  const stocks=pages.flatMap(p=>JSON.parse(p.items));
  if(!stocks.length||new Set(stocks.map(s=>s.code)).size!==stocks.length)throw Error('交易所目录出现缺失或重复，保留原目录');
  await catalog(db,{date,stocks});
  await setValue(db,'cloud-catalog',scope);
}

async function stockMessage(env,{run,code,day,expected,kind}) {
  if(day!==shanghai())return;
  const db=env.DB,now=Date.now(),lease=now+180000;
  const lock=await statement(db,'UPDATE cloud_item SET ready_at=?,attempt=attempt+1 WHERE run=? AND code=? AND done=0 AND ready_at<=?',lease,run,code,now).run();
  if(!lock.meta.changes)return;
  try{
    const row=await statement(db,'SELECT c.meta,o.brief,o.detail FROM company c LEFT JOIN obs o USING(code) WHERE c.code=? AND c.active=1',code).first();
    if(row){
      const prior=row.brief?{...JSON.parse(row.brief),...JSON.parse(row.detail)}:null;
      const {stock,missing}=await collectStock(JSON.parse(row.meta),prior,day,expected,kind);
      await saveStock(db,stock);
      if(missing.length)throw Error('已更新价格，待重试：'+missing.join('、'));
    }
    await statement(db,"UPDATE cloud_item SET done=1,error='' WHERE run=? AND code=? AND ready_at=?",run,code,lease).run();
  }catch(e){
    await statement(db,'UPDATE cloud_item SET ready_at=?,error=? WHERE run=? AND code=? AND ready_at=?',Date.now()+270000,message(e),run,code,lease).run();
  }
}

async function dispatch(env,time) {
  const db=env.DB,day=shanghai(time),local=new Date(time+28800000),min=local.getUTCHours()*60+local.getUTCMinutes();
  if(day!==shanghai())return;
  const target=[unlockSlot(time),(await value(db,'unlocks-request'))||''].sort().at(-1);
  if((await value(db,'unlocks-synced'))!==target)await env.WORK.sendBatch([{body:{type:'unlocks',target}}]);
  const days=await marketDays(db,day);
  if(!Object.hasOwn(days,day))throw Error('当日交易日历待核实');
  const expected=Object.keys(days).filter(d=>days[d]&&(d<day||d===day&&min>=930)).sort().at(-1);
  if(!expected)throw Error('最近交易日尚未确认');
  await enqueueUnlockMetrics(db,env.WORK,expected);
  const conf=await db.prepare('SELECT value FROM rules ORDER BY version DESC LIMIT 1').first();
  const scope=day+'/'+(conf?JSON.parse(conf.value).years:3);
  const catalogReady=await value(db,'cloud-catalog')===scope;
  if(!catalogReady)await env.WORK.sendBatch(exchanges.map(exchange=>({body:{type:'catalog',scope,exchange}})));
  const at=timestamp();
  await statement(db,`UPDATE jobs SET state='采集未完成',message='当日窗口结束，保留已核实的行情和错误记录'
    WHERE id IN (SELECT DISTINCT run FROM cloud_item WHERE run<?) AND state IN ('运行中','待重试','排队中')`,day).run();
  for(const [kind,start,end] of schedule){
    if(min<start||min>=end||kind!=='公告财报'&&!days[day])continue;
    await statement(db,"INSERT OR IGNORE INTO jobs(id,kind,at,state,message) VALUES(?,?,?,'排队中','等待云端采集')",day+'/'+kind,kind,at).run();
  }
  await statement(db,"UPDATE jobs SET state='已过采集窗口',message='未在盘中窗口核齐数据' WHERE substr(id,1,10)=? AND state IN ('运行中','排队中','待重试') AND ((kind='隔夜公告' AND ?>=540) OR (kind='盘前摘要' AND ?>=600) OR (kind='午盘行情' AND ?>=750))",day,min,min,min).run();
  const jobs=await rows(db,`SELECT id,kind FROM jobs WHERE substr(id,1,10)=? AND kind IN
    ('手动刷新','云端采集核验','公告财报','收盘行情','午盘行情','盘前摘要','隔夜公告') AND state IN ('运行中','排队中','待重试') ORDER BY at`,day);
  for(const job of jobs){
    await statement(db,'INSERT OR IGNORE INTO cloud_item(run,code) SELECT ?,code FROM company WHERE active=1',job.id).run();
    const pending=await rows(db,'SELECT code FROM cloud_item WHERE run=? AND done=0 AND ready_at<=? ORDER BY attempt,code LIMIT 60',job.id,Date.now());
    if(pending.length)await env.WORK.sendBatch(pending.map(({code})=>({body:{type:'stock',run:job.id,kind:job.kind,day,expected,code}})));
    const stats=await statement(db,"SELECT count(*) total,COALESCE(sum(done),0) done,max(nullif(error,'')) error FROM cloud_item WHERE run=?",job.id).first();
    const status=stats.error?'待重试':'运行中';
    let note='云端采集 '+stats.done+' / '+stats.total;
    if(!catalogReady)note+='，等待交易所目录';
    if(stats.error)note+='，'+stats.error;
    if(catalogReady&&stats.total&&stats.done===stats.total){
      await report(db,job.kind,job.id);
      await statement(db,"UPDATE jobs SET state='完成',cursor=?,message=? WHERE id=?",stats.done,note+'，核验收盘日 '+expected,job.id).run();
    }else await statement(db,"UPDATE jobs SET state=?,cursor=?,message=? WHERE id=? AND state<>'完成'",status,stats.done,note,job.id).run();
  }
  await setValue(db,'collector-heartbeat',at);
  if(min<5){
    const cutoff=shanghai(time-7*86400000);
    await db.batch([statement(db,'DELETE FROM cloud_item WHERE run<?',cutoff),statement(db,'DELETE FROM cloud_catalog WHERE scope<?',cutoff)]);
  }
}

export default {
  async scheduled(event,env){await dispatch(env,event.scheduledTime)},
  async queue(batch,env){
    for(const msg of batch.messages){
      const body=msg.body;
      try{
        if(body.type==='unlocks')await syncUnlocks(env.DB,body.target);
        else if(body.type==='unlock-metrics')await saveUnlockMetrics(env.DB,body);
        else if(body.type==='stock')await stockMessage(env,body);
        else if(body.type==='catalog'&&exchanges.includes(body.exchange))await catalogBatch(env,body.scope,body.exchange);
        else if(body.type==='dispatch')await dispatch(env,Date.now());
        msg.ack();
      }catch(e){console.error(body.type,message(e));msg.retry({delaySeconds:30})}
    }
  }
};
