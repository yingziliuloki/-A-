const east='https://datacenter-web.eastmoney.com/api/data/v1/get';
const num=v=>v!=null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
const positive=v=>num(v)>0?Number(v):null;

async function financialRow(reportName,columns,id,condition,sortColumns,fetcher){
  const url=new URL(east);
  url.search=new URLSearchParams({reportName,columns:'SECUCODE,'+columns,filter:'(SECUCODE="'+id+'")'+condition,pageSize:'1',sortColumns,sortTypes:sortColumns.split(',').map(()=>'-1').join(',')});
  const response=await fetcher(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('东方财富行情 HTTP '+response.status);
  const data=await response.json();
  if(data.code===9201)return null;
  if(data.code!==0||!Array.isArray(data.result?.data))throw Error('财务数据待核查 '+reportName);
  const row=data.result.data[0];
  if(row&&row.SECUCODE!==id)throw Error('证券代码不匹配');
  return row||null;
}

export function comparableIssue(text,symbol,issue,listed,day) {
  if(!issue||!listed||listed>day)return null;
  const prefix='var '+symbol+'hfq=';
  if(!text.startsWith(prefix))return null;
  const data=JSON.parse(text.slice(prefix.length).split('/*')[0].trim().replace(/;$/,''));
  if(!Array.isArray(data.data)||data.total!==data.data.length)return null;
  const chain=data.data.filter(r=>r.d<=day).sort((a,b)=>a.d.localeCompare(b.d));
  const base=chain.find(r=>r.d===listed);
  if(!base||chain.some((r,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(r.d)||!positive(r.f)||r.c!=null||(i&&r.d===chain[i-1].d)))return null;
  return issue*Number(base.f)/Number(chain.at(-1).f);
}

export async function collectUnlockMetric(stock,expected,core,fetcher=fetch) {
  const id=stock.code+'.'+stock.exchange,symbol=stock.exchange.toLowerCase()+stock.code;
  const quote=await financialRow('RPT_VALUEANALYSIS_DET','TRADE_DATE,CLOSE_PRICE,PE_TTM,PB_MRQ,PS_TTM,TOTAL_MARKET_CAP',id,"(TRADE_DATE<='"+expected+"')",'TRADE_DATE',fetcher);
  const date=quote?.TRADE_DATE?.slice(0,10),close=positive(quote?.CLOSE_PRICE);
  if(!close||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>expected)throw Error('收盘行情待核查');
  const [ipo,body]=await Promise.all([
    financialRow('RPTA_APP_IPOAPPLY','ISSUE_PRICE,LISTING_DATE',id,"(LISTING_DATE<='"+date+"')",'LISTING_DATE',fetcher).catch(()=>null),
    fetcher('https://finance.sina.com.cn/realstock/company/'+symbol+'/hfq.js',{signal:AbortSignal.timeout(12000)}).then(r=>r.ok?r.text():'').catch(()=>'')
  ]);
  const issue=positive(ipo?.ISSUE_PRICE)||positive(core?.issue);
  let comparable=null;
  try{comparable=comparableIssue(body,symbol,issue,ipo?.LISTING_DATE?.slice(0,10),date)}catch{/* Malformed factor series is unavailable. */}
  if(!comparable&&core?.date===date&&core.close===close&&core.issue===issue)comparable=positive(core.metrics?.comparable);
  return {date,close,issue,comparable,discount:comparable?100*(1-close/comparable):null,nominal:issue?100*(1-close/issue):null,
    pe:num(quote.PE_TTM),pb:num(quote.PB_MRQ),ps:num(quote.PS_TTM),cap:positive(quote.TOTAL_MARKET_CAP),collected:new Date().toISOString()};
}

export async function enqueueUnlockMetrics(db,queue,expected){
  const {results}=await db.prepare(`SELECT DISTINCT json_extract(e.value,'$.code') AS code,json_extract(e.value,'$.exchange') AS exchange
    FROM kv k,json_each(k.value,'$.events') e LEFT JOIN unlock_metric m ON m.code=json_extract(e.value,'$.code')
    WHERE k.k='unlocks-pool' AND (m.code IS NULL OR m.checked_day<? OR (m.checked_day=? AND m.retry_at>0 AND m.retry_at<=?))
    ORDER BY json_extract(e.value,'$.code')`).bind(expected,expected,Date.now()).all();
  const batch=[];
  for(let i=0;i<results.length;i+=3)batch.push({body:{type:'unlock-metrics',expected,stocks:results.slice(i,i+3)}});
  for(let i=0;i<batch.length;i+=100)await queue.sendBatch(batch.slice(i,i+100));
}

export async function saveUnlockMetrics(db,{expected,stocks},fetcher=fetch){
  for(const stock of stocks){
    const previous=await db.prepare('SELECT checked_day,payload,retry_at FROM unlock_metric WHERE code=?').bind(stock.code).first();
    if(previous&&(previous.checked_day>expected||(previous.checked_day===expected&&(previous.retry_at===0||previous.retry_at>Date.now()))))continue;
    const core=await db.prepare('SELECT brief FROM obs WHERE code=?').bind(stock.code).first();
    const old=previous?JSON.parse(previous.payload):null;
    let metric;
    try{metric=await collectUnlockMetric(stock,expected,core?JSON.parse(core.brief):null,fetcher)}catch{metric=null}
    if(old?.date&&(!metric?.date||old.date>metric.date))metric=old;
    else if(metric&&old?.date===metric.date&&old.close===metric.close){
      for(const key of ['pe','pb','ps','cap'])metric[key]??=old[key];
      if(metric.issue==null||metric.issue===old.issue){
        for(const key of ['issue','comparable','discount','nominal'])metric[key]??=old[key];
      }
    }
    const retry=(!metric||metric.date!==expected)?Date.now()+30*60000:(!metric.comparable||metric.pe==null||metric.pb==null)?Date.now()+6*3600000:0;
    await db.prepare(`INSERT INTO unlock_metric VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET
      checked_day=excluded.checked_day,payload=excluded.payload,retry_at=excluded.retry_at
      WHERE excluded.checked_day>=unlock_metric.checked_day`).bind(stock.code,expected,JSON.stringify(metric),retry).run();
  }
}
