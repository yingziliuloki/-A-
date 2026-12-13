import {announcements,observation,shanghai} from '../../src/market.mjs';

async function getJson(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('行情来源 HTTP '+response.status);
  return response.json();
}

async function filings(meta,date) {
  try{return await announcements(meta,date)}catch{
    const url=new URL('https://np-anotice-stock.eastmoney.com/api/security/ann');
    url.search=new URLSearchParams({stock_list:meta.code,page_index:'1',page_size:'100',ann_type:'A',client_source:'web',sr:'-1'});
    const data=await getJson(url);
    if(Number(data.success)!==1||!Array.isArray(data.data?.list))throw Error('公告来源不可用');
    const since=shanghai(Date.parse(date)-30*86400000);
    return data.data.list.filter(x=>x.codes?.some(c=>c.stock_code===meta.code)&&/^AN\d+$/.test(x.art_code)&&x.notice_date.slice(0,10)>=since&&x.notice_date.slice(0,10)<=date).map(x=>({
      code:meta.code,name:meta.name,date:x.notice_date.slice(0,10),title:x.title,id:x.art_code,
      url:'https://data.eastmoney.com/notices/detail/'+meta.code+'/'+x.art_code+'.html'
    }));
  }
}

async function sinaDaily(meta,expected) {
  const symbol=meta.exchange.toLowerCase()+meta.code;
  const source='https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?'+new URLSearchParams({symbol,scale:'240',ma:'no',datalen:'1023'});
  const data=await getJson(source);
  if(!Array.isArray(data))throw Error('备用日线不可用');
  const history=data.filter(r=>r.day>=meta.listed&&r.day<=expected).map(r=>[r.day,+r.open,+r.close,+r.high,+r.low,Number(r.volume)/100]);
  if(history.at(-1)?.[0]!==expected||history.some((r,i)=>!r.slice(1).every(Number.isFinite)||Math.min(...r.slice(1,5))<=0||r[3]<Math.max(r[1],r[2])||r[4]>Math.min(r[1],r[2])||(i&&r[0]<=history[i-1][0])))throw Error('备用日线尚未确认 '+expected);
  return {source,history};
}

export function retainHistory(s,prior) {
  if(!prior?.history?.length||!s.history?.length)return;
  const old=new Map(prior.history.map(r=>[r[0],r]));
  const overlap=s.history.filter(r=>old.has(r[0]));
  if(!overlap.length)return;
  if(overlap.some(r=>r.slice(1,5).some((v,i)=>Math.abs(Number(v)-Number(old.get(r[0])[i+1]))>0.005))){
    if(s.history[0][0]>prior.history[0][0]||Number(s.close)!==Number(prior.close)&&s.date===prior.date)throw Error('新旧不复权行情冲突，保留已有记录');
    return;
  }
  const merged=new Map(prior.history.filter(r=>r[0]<=s.date).map(r=>[r[0],r]));
  for(const r of s.history)merged.set(r[0],r);
  s.history=[...merged.values()].sort((a,b)=>a[0].localeCompare(b[0]));
  if(!s.factors&&prior.factors){
    s.factors=prior.factors;s.sources.adjustment=prior.sources.adjustment;
  }
}

export async function collectStock(meta,prior,date,expected,kind) {
  const started=new Date().toISOString();
  const [s,news]=await Promise.all([observation({...meta},date),filings(meta,date).then(data=>({data}),()=>({error:true}))]);
  if(!s.date||s.date<expected){
    const alt=await sinaDaily(meta,expected);
    s.history=alt.history;s.date=expected;s.close=alt.history.at(-1)[2];s.sources.prices=alt.source;s.factors=null;
  }
  if(s.date!==expected)throw Error('期望收盘日 '+expected+'，来源返回 '+s.date);
  retainHistory(s,prior);
  if(s.factors&&s.history.every(r=>Number(s.factors[r[0]])>0))s.warnings=s.warnings.filter(x=>x!=='除权参考价链待核实');
  else if(!s.warnings.includes('除权参考价链待核实'))s.warnings.push('除权参考价链待核实');
  if(!s.issue&&prior?.issue){s.issue=prior.issue;s.sources.ipo=prior.sources.ipo}
  if(!s.report&&prior?.report){
    for(const k of ['report','disclosed','earnings','adjustedEarnings','growth','debt','cash','financialHistory'])s[k]=prior[k];
    s.sources.finance=prior.sources.finance;s.sources.cash=prior.sources.cash;
    s.warnings.push('本轮财报查询缺失，沿用已存报告期');
  }else if(s.report&&s.report===prior?.report&&s.cash==null&&prior.cash!=null){s.cash=prior.cash;s.sources.cash=prior.sources.cash}
  if(s.warnings.includes('限售解禁')&&prior?.unlocks){s.unlocks=prior.unlocks;s.sources.unlock=prior.sources.unlock}
  if(news.error){s.news=prior?.news||[];s.warnings.push('本轮公告查询缺失')}
  else s.news=news.data;
  s.collected=started;s.collector='cloudflare';
  const missing=[];
  if(['公告财报','隔夜公告','云端采集核验'].includes(kind)&&news.error)missing.push('公告');
  if(['公告财报','云端采集核验'].includes(kind)){
    if(s.warnings.includes('财务指标'))missing.push('财务指标');
    if(s.warnings.includes('现金流量表'))missing.push('现金流量表');
  }
  return {stock:s,missing};
}
