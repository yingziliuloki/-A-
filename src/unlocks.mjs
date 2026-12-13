import {shanghai} from './market.mjs';

const unlockMarkets={sh:['SH','主板'],szzb:['SZ','主板'],cyb:['SZ','创业板'],kcb:['SH','科创板']};
const unlockDayMs=86400000;
const unlockColumns='SECUCODE,SECURITY_CODE,SECURITY_NAME_ABBR,MARKET_TYPE,SECURITY_TYPE_CODE,LISTING_STATE,FREE_DATE,FREE_SHARES_TYPE,ABLE_FREE_SHARES,CURRENT_FREE_SHARES,TOTALSHARES_RATIO,BATCH_HOLDER_NUM';
const unlockKv=async(db,key)=>JSON.parse((await db.prepare('SELECT value FROM kv WHERE k=?').bind(key).first())?.value||'null');
const unlockNumber=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x))&&Number(x)>=0?Number(x):null;

export function unlockSlot(time) {
  const midnight=Date.parse(shanghai(time)+'T00:00:00+08:00');
  const elapsed=(time-midnight)/60000;
  return new Date(midnight+[0,510,540,700,930,1200].filter(m=>m<=elapsed).at(-1)*60000).toISOString();
}

export function unlockEvent(row){
  const market=unlockMarkets[row.MARKET_TYPE],code=row.SECURITY_CODE,name=row.SECURITY_NAME_ABBR;
  if(!market||row.SECURITY_TYPE_CODE!=='058001001'||String(row.LISTING_STATE)!=='0'||!/^\d{6}$/.test(code)||row.SECUCODE!==code+'.'+market[0]||!name||/ST|退市|^退|退$/i.test(name))return null;
  const fraction=unlockNumber(row.TOTALSHARES_RATIO);
  return {code,name,exchange:market[0],board:market[1],date:row.FREE_DATE.slice(0,10),type:row.FREE_SHARES_TYPE||'待披露',
    planned:unlockNumber(row.ABLE_FREE_SHARES),shares:unlockNumber(row.CURRENT_FREE_SHARES),percent:fraction===null?null:fraction*100,holders:unlockNumber(row.BATCH_HOLDER_NUM)};
}

export async function syncUnlocks(db,target,fetcher=fetch){
  if((await unlockKv(db,'unlocks-synced'))>=target)return;
  const day=shanghai(),through=shanghai(Date.parse(day)+90*unlockDayMs);
  const events=[],seen=new Set();
  let pages=1,total=0,received=0;
  for(let page=1;page<=pages;page++){
    const url=new URL('https://datacenter-web.eastmoney.com/api/data/v1/get');
    url.search=new URLSearchParams({reportName:'RPT_LIFT_STAGE',columns:unlockColumns,
      filter:"(FREE_DATE>='"+day+"')(FREE_DATE<='"+through+"')",sortColumns:'FREE_DATE,SECURITY_CODE,FREE_SHARES_TYPE',sortTypes:'1,1,1',pageSize:'500',pageNumber:String(page)});
    const response=await fetcher(url,{signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error('解禁日历 HTTP '+response.status);
    const data=await response.json(),result=data.result;
    if(data.code!==0||!result||!Array.isArray(result.data)||!Number.isInteger(result.count)||!Number.isInteger(result.pages)||result.pages!==Math.ceil(result.count/500))throw Error('解禁日历分页未核齐');
    if(page===1){pages=result.pages;total=result.count}
    if(result.count!==total||result.pages!==pages)throw Error('解禁日历更新中，稍后重查');
    for(const row of result.data){
      const date=row.FREE_DATE?.slice(0,10);
      if(!date||date<day||date>through)throw Error('解禁日期超出查询区间');
      const id=[row.SECUCODE,date,row.FREE_SHARES_TYPE].join('/');
      if(seen.has(id))throw Error('解禁日历分页重复');
      seen.add(id);received++;
      const event=unlockEvent(row);
      if(event)events.push(event);
    }
  }
  if(received!==total)throw Error('解禁日历记录数不完整');
  const collected=new Date().toISOString();
  const snapshot={day,through,target,collected,events};
  await db.batch([
    db.prepare("INSERT INTO kv VALUES('unlocks-pool',?) ON CONFLICT(k) DO UPDATE SET value=excluded.value WHERE json_extract(excluded.value,'$.target')>json_extract(kv.value,'$.target')").bind(JSON.stringify(snapshot)),
    db.prepare("INSERT INTO kv VALUES('unlocks-synced',?) ON CONFLICT(k) DO UPDATE SET value=excluded.value WHERE excluded.value>kv.value").bind(JSON.stringify(target))
  ]);
}

export async function unlockView(db,settings,params){
  const days=Number(params.get('days')||30),outside=params.get('scope')==='outside';
  if(![7,30,60,90].includes(days))return null;
  const snapshot=await unlockKv(db,'unlocks-pool'),day=shanghai(),end=shanghai(Date.parse(day)+days*unlockDayMs);
  if(!snapshot)return {day,end,days,events:[],collected:null};
  const [{results:metrics},{results:calendars}]=await Promise.all([
    db.prepare("SELECT m.code,m.payload FROM unlock_metric m WHERE m.code IN (SELECT json_extract(value,'$.code') FROM json_each(?,'$.events'))").bind(JSON.stringify(snapshot)).all(),
    db.prepare("SELECT value FROM kv WHERE k LIKE 'cal-%' ORDER BY k DESC LIMIT 3").all()
  ]);
  const byCode=new Map(metrics.map(m=>[m.code,JSON.parse(m.payload)]));
  const tradingDays=Object.assign({},...calendars.map(c=>JSON.parse(c.value).days));
  const afterClose=Date.now()>=Date.parse(day+'T15:30:00+08:00');
  const expectedClose=Object.keys(tradingDays).filter(d=>tradingDays[d]&&(d<day||d===day&&afterClose)).sort().at(-1)||null;
  const events=snapshot.events.filter(x=>{
    const permitted=(x.board!=='科创板'||settings.star)&&(x.board!=='创业板'||settings.gem);
    return Boolean(permitted)!==outside&&x.date>=day&&x.date<=end;
  }).map(x=>({...x,metric:byCode.get(x.code)||null}));
  return {day,end,days,collected:snapshot.collected,through:snapshot.through,asOf:snapshot.day,expectedClose,events};
}
