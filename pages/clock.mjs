import {calendar, shanghai} from '../src/market.mjs';
import {defaults, periodState} from '../src/rules.mjs';
import {report} from '../src/server.mjs';

const query = (db, sql, ...params) => db.prepare(sql).bind(...params);
const record = (db, key, value) => query(db,
  'INSERT INTO kv(k,value) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value',
  key, JSON.stringify(value)).run();

async function sendNotice(db, id, at, title) {
  await query(db, 'INSERT OR IGNORE INTO notice(id,at,title) VALUES(?,?,?)', id, at, title).run();
}

async function periodNotices(db, date, at) {
  const row = await db.prepare('SELECT value FROM rules ORDER BY version DESC LIMIT 1').first();
  const p = periodState(row ? JSON.parse(row.value) : defaults, date);
  if ([30,14,7,3,1].includes(p.until)) {
    const text = p.next.name+'将在 '+p.until+' 天后开始，请复核持仓周期内的减持与解禁。';
    await sendNotice(db,date+text,at,text);
  }
  if ([14,7,3,1].includes(p.left)) {
    const text = p.current.name+'距结束还有 '+p.left+' 天，请复核本周期变化。';
    await sendNotice(db,date+text,at,text);
  }
}

async function tradeDays(db, date) {
  const key='cal-'+date.slice(0,7);
  const row=await query(db,'SELECT value FROM kv WHERE k=?',key).first();
  let cal=row && JSON.parse(row.value);
  if(!cal || !Object.hasOwn(cal.days,date)) {
    cal=await calendar(date.slice(0,7));
    if(!Object.hasOwn(cal.days,date))throw Error('当日交易日历待核验');
    await record(db,key,cal);
  }
  return cal.days;
}

export async function runClock(db, time) {
  const date=shanghai(time), at=new Date(time).toISOString();
  if(date!==shanghai())return;
  const local=new Date(time+8*3600000), hour=local.getUTCHours(), minutes=hour*60+local.getUTCMinutes();
  await record(db,'clock-heartbeat',at);
  if(hour<8)return;
  await periodNotices(db,date,at);
  if(hour<17)return;
  const days=await tradeDays(db,date);
  const month=date.slice(0,7);
  const trading=Object.keys(days).filter(d=>d.startsWith(month)&&days[d]).sort();
  let expected=trading.filter(d=>d<=date).at(-1);
  const due=[];
  if(days[date])due.push('增量日报');
  if(local.getUTCDay()===5 && hour>=18)due.push('完整周报');
  const monthEnd=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,0)).toISOString().slice(0,10);
  if(Object.hasOwn(days,monthEnd) && trading.at(-1)===date && minutes>=18*60+30)due.push('月度报告');
  if(due.length&&!expected){
    const priorEnd=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),0)).toISOString().slice(0,10);
    const priorDays=await tradeDays(db,priorEnd);
    expected=Object.keys(priorDays).filter(d=>priorDays[d]&&d<=priorEnd).sort().at(-1);
  }
  for(const kind of due) {
    const id=date+'/'+kind;
    const job=await query(db,'SELECT state FROM jobs WHERE id=?',id).first();
    if(job?.state==='完成')continue;
    const meta=await query(db,"SELECT value FROM kv WHERE k='catalog-date'").first();
    const stats=await query(db,`SELECT count(*) AS total,
      sum(CASE WHEN json_extract(brief,'$.date')=? OR json_extract(brief,'$.suspendedOn')=? THEN 1 ELSE 0 END) AS ready
      FROM company LEFT JOIN obs USING(code) WHERE active=1`,expected||'',expected||'').first();
    const ready=expected && meta && JSON.parse(meta.value)>=expected && stats.total>0 && stats.ready===stats.total;
    let state='等待收盘数据', message='已确认 '+(stats.ready||0)+' / '+stats.total+'，目标日期 '+(expected||'待核验');
    if(ready) {
      await report(db,kind,id);
      state='完成';
      message='云端按 '+expected+' 已核验日线及当前规则生成快照';
    }
    await query(db,`INSERT INTO jobs(id,kind,at,state,cursor,message) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET state=excluded.state, cursor=excluded.cursor, message=excluded.message
      WHERE jobs.state<>'完成'`,id,kind,at,state,stats.ready||0,message).run();
    if(!ready&&hour>=20)await sendNotice(db,id+'/数据',at,kind+'尚待收盘数据 · '+message);
  }
}

export default {
  async scheduled(event,env) {
    try { await runClock(env.DB,event.scheduledTime); }
    catch (error) {
      await sendNotice(env.DB,shanghai()+'/云端报告异常',new Date().toISOString(),'云端报告待重试 · '+error.message);
      throw error;
    }
  }
};
