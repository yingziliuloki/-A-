const SSE = 'https://query.sse.com.cn/sseQuery/commonQuery.do';
const SZSE = 'https://www.szse.cn/api/report/ShowReport/data';
const EAST = 'https://datacenter.eastmoney.com/securities/api/data/v1/get';
const IPO = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const CNINFO = 'https://www.cninfo.com.cn/new/hisAnnouncement/query';
export const shanghai = (time = Date.now()) => new Date(Number(time) + 28800000).toISOString().slice(0, 10);
const day = v => typeof v === 'string' ? v.slice(0,10) : null;
function url(base, params) {return base + '?' + new URLSearchParams(params)}
async function from(address, options={}) {
  const response = await fetch(address,{...options,signal:AbortSignal.timeout(15000)});
  if (!response.ok) throw Error('上游 HTTP ' + response.status);
  return response.json();
}
export async function catalogPage(exchange, page=1, year=new Date().getUTCFullYear()-2) {
  let items, next, link;
  if (exchange === 'SZ') {
    link=url(SZSE,{SHOWTYPE:'JSON',CATALOGID:'1110',TABKEY:'tab1',txtShengorShi:'浙江',PAGENO:page});
    const [result]=await from(link);
    if (result.metadata.name!=='A股列表' || !result.data.length) throw Error('深交所证券目录缺失');
    next=page < Number(result.metadata.pagecount);
    items=result.data.map(r=>({code:r.agdm,name:r.agjc.replace(/<[^>]+>/g,''),listed:r.agssrq,board:r.bk,industry:r.sshymc}));
  } else {
    const star=exchange==='STAR';
    link=url(SSE,{sqlId:'COMMON_SSE_CP_GPJCTPZ_GPLB_GP_L',isPagination:'true','pageHelp.pageSize':500,'pageHelp.pageNo':page,'pageHelp.cacheSize':1,STOCK_TYPE:star?'8':'1',REG_PROVINCE:'330000'});
    const result=await from(link,{headers:{Referer:'https://www.sse.com.cn/'}});
    if (!result.result?.length) throw Error('上交所证券目录缺失');
    next=page*500 < Number(result.pageHelp.total);
    items=result.result.filter(r=>r.STATE_CODE==='2'&&r.DELIST_DATE==='-'&&r.AREA_NAME==='330000'&&r.STOCK_TYPE===(star?'8':'1')&&r.LIST_BOARD===(star?'2':'1')).map(r=>({code:r.A_STOCK_CODE,name:r.SEC_NAME_CN,listed:r.LIST_DATE.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'),board:star?'科创板':'主板',industry:r.CSRC_CODE_DESC}));
  }
  const today=shanghai();
  items=items.filter(r=>/^\d{6}$/.test(r.code)&&r.name && !/ST|退市|^退|退$/i.test(r.name)&&['主板','科创板','创业板'].includes(r.board)&&r.listed>=year+'-01-01'&&r.listed<=today);
  return {items:items.map(r=>({...r,exchange:exchange==='SZ'?'SZ':'SH',kind:'A股',province:'浙江',metaSource:link,metaDate:today})),next};
}
export async function calendar(month) {
  const link=url('https://www.szse.cn/api/report/exchange/onepersistenthour/monthList',{month});
  const result=await from(link);
  if (!result.data?.some(x=>x.jyrq.startsWith(month))) throw Error('交易日历未发布');
  return {source:link,days:Object.fromEntries(result.data.filter(x=>x.jybz==='0'||x.jybz==='1').map(x=>[x.jyrq,x.jybz==='1']))};
}
async function dataset(report, cols, filter, order, endpoint=EAST, size=1) {
  const link=url(endpoint,{reportName:report,columns:cols,filter,sortColumns:order,sortTypes:-1,pageSize:size});
  const result=await from(link);
  if(!result.success && result.code!==0 && result.code!==9201) throw Error(report+' 来源不可用');
  return {rows:result.result?.data || [],link};
}
export async function observation(s, date=shanghai()) {
  const id=s.code+'.'+s.exchange, symbol=s.exchange.toLowerCase()+s.code;
  const f='(SECUCODE="'+id+'")', released='(NOTICE_DATE<=\''+date+'\')';
  const prices=url('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get',{param:symbol+',day,,,640,'});
  const eastBars=url('https://push2his.eastmoney.com/api/qt/stock/kline/get',{secid:(s.exchange==='SH'?'1.':'0.')+s.code,klt:101,fqt:0,beg:s.listed.replaceAll('-',''),end:date.replaceAll('-',''),fields1:'f1,f2,f3',fields2:'f51,f52,f53,f54,f55,f56,f59,f60'});
  const [ipo,finance,cash,bars,chain,unlock]=await Promise.allSettled([
    dataset('RPTA_APP_IPOAPPLY','SECUCODE,ISSUE_PRICE,LISTING_DATE',f,'LISTING_DATE',IPO),
    dataset('RPT_F10_FINANCE_MAINFINADATA','SECUCODE,REPORT_DATE,NOTICE_DATE,PARENTNETPROFIT,KCFJCXSYJLR,PARENTNETPROFITTZ,ZCFZL',f+released,'REPORT_DATE',EAST,8),
    dataset('RPT_DMSK_FN_CASHFLOW','SECUCODE,REPORT_DATE,NOTICE_DATE,NETCASH_OPERATE',f+released,'REPORT_DATE',EAST,8),
    from(prices),from(eastBars),dataset('RPT_LIFT_STAGE','SECUCODE,FREE_DATE,CURRENT_FREE_SHARES,FREE_SHARES_TYPE,TOTALSHARES_RATIO,FREE_RATIO',f+'(FREE_DATE>=\''+date+'\')','FREE_DATE',IPO,100)
  ]);
  const warnings=[],sources={metadata:s.metaSource,prices}, value=(result,k)=>{if(result.status==='fulfilled')return result.value;warnings.push(k);return null};
  const i=value(ipo,'IPO发行价'),b=value(bars,'历史行情'),fin=value(finance,'财务指标'),cf=value(cash,'现金流量表');
  if(i)sources.ipo=i.link;if(fin)sources.finance=fin.link;if(cf)sources.cash=cf.link;
  const tradeTime=b?.data?.[symbol]?.qt?.[symbol]?.[30]||'';
  const nowCN=new Date(Date.now()+28800000);
  const confirmedToday=nowCN.getUTCHours()>=15 && tradeTime.slice(0,8)===date.replaceAll('-','') && Number(tradeTime.slice(8,12))>=1500;
  let history=(b?.data?.[symbol]?.day||[]).filter(x=>x[0]<date||(x[0]===date&&confirmedToday)).map(x=>x.slice(0,6)).filter(x=>x.length===6&&x.slice(1).every(n=>Number.isFinite(Number(n)))&&Number(x[2])>0);
  if(history.length && history[0][0]>s.listed){
    try{
      const left=url('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get',{param:[symbol,'day',s.listed,history[0][0],640,''].join(',')});
      const earlier=(await from(left))?.data?.[symbol]?.day||[];
      if(earlier.at(-1)?.[0]===history[0][0] && Number(earlier.at(-1)[2])===Number(history[0][2]))history=[...earlier.slice(0,-1).map(x=>x.slice(0,6)),...history];
    }catch{warnings.push('较早历史日线待核实')}
  }
  const raw=value(chain,'除权参考价'), unlocks=value(unlock,'限售解禁');
  const lines=(raw?.data?.klines||[]).map(x=>x.split(',')).filter(x=>x[0]<date||(x[0]===date&&confirmedToday));
  let factors=null;
  if(raw?.data?.code===s.code && history.length && lines[0]?.[0]===s.listed && lines.at(-1)?.[0]===history.at(-1)[0] && Number(lines.at(-1)[2])===Number(history.at(-1)[2])){
    let factor=1, prev=0, lastDate='';
    const computed={};
    for(const row of lines){
      const close=Number(row[2]),reference=Math.round((close-Number(row[7]))*100)/100;
      if(!row[7]||!Number.isFinite(reference)||reference<=0||close<=0||row[0]<=lastDate){factor=NaN;break}
      if(prev)factor*=prev/reference;
      computed[row[0]]=factor;
      prev=close;lastDate=row[0];
    }
    if(Number.isFinite(factor)){factors=computed;history=lines.map(x=>x.slice(0,6));sources.adjustment=eastBars}
  }
  if(!factors && history.length){
    const factorUrl='https://finance.sina.com.cn/realstock/company/'+symbol+'/hfq.js';
    try{
      const response=await fetch(factorUrl,{signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error('后复权表不可用');
      const body=await response.text(), start='var '+symbol+'hfq=';
      if(!body.startsWith(start))throw Error('证券不匹配');
      const payload=JSON.parse(body.slice(start.length).split('/*')[0].trim().replace(/;$/,''));
      const schedule=payload.data.filter(x=>x.d<=history.at(-1)[0]).sort((a,b)=>a.d.localeCompare(b.d));
      if(payload.total!==payload.data.length||!schedule.some(x=>x.d===s.listed)||schedule.some(x=>!Number.isFinite(Number(x.f))||Number(x.f)<=0||x.c!=null))throw Error('因子不完整');
      const expanded={};
      for(const d of [s.listed,...history.map(x=>x[0])])expanded[d]=Number(schedule.filter(x=>x.d<=d).at(-1).f);
      factors=expanded;sources.adjustment=factorUrl;
    }catch{warnings.push('除权参考价链待核实')}
  }
  if(unlocks)sources.unlock=unlocks.link;
  const latest=history.at(-1), report=fin?.rows[0];
  const cashflow=cf?.rows.find(x=>x.REPORT_DATE===report?.REPORT_DATE);
  if(!latest) warnings.push('已收盘日线');
  const quote=b?.data?.[symbol]?.qt?.[symbol]||[];
  s.spot=Number(quote[3])||null;
  return {...s,collected:new Date().toISOString(),sources,warnings,history,factors,unlocks:unlocks?.rows||[],cap:Number(quote[45])||null,pe:Number(quote[39])||null,quoteTime:tradeTime,issue:i?.rows[0]?.ISSUE_PRICE??null,close:latest?Number(latest[2]):null,date:latest?.[0]??null,report:day(report?.REPORT_DATE),disclosed:day(report?.NOTICE_DATE),earnings:report?.PARENTNETPROFIT??null,adjustedEarnings:report?.KCFJCXSYJLR??null,growth:report?.PARENTNETPROFITTZ??null,debt:report?.ZCFZL??null,cash:cashflow?.NETCASH_OPERATE??null,financialHistory:fin?.rows||[]};
}
let organizations;
export async function announcements(s, date=shanghai()) {
  if(!organizations)organizations=(await from('https://www.cninfo.com.cn/new/data/szse_stock.json')).stockList;
  const org=organizations.find(x=>x.code===s.code&&x.category==='A股');
  if(!org)throw Error('巨潮发行人标识缺失');
  const start=shanghai(Date.parse(date)-30*86400000), opts={method:'POST',headers:{Referer:'https://www.cninfo.com.cn/','Content-Type':'application/x-www-form-urlencoded'}};
  const result=await from(CNINFO,{...opts,body:new URLSearchParams({pageNum:1,pageSize:30,column:s.exchange==='SH'?'sse':'szse',tabName:'fulltext',stock:s.code+','+org.orgId,searchkey:'',seDate:start+'~'+date,isHLtitle:'false'})});
  if(!Array.isArray(result.announcements)&&result.totalAnnouncement!==0)throw Error('公告来源不可用');
  return (result.announcements||[]).filter(x=>x.secCode===s.code && /^finalpage\/[\w./-]+\.pdf$/i.test(x.adjunctUrl)).map(x=>({code:s.code,name:s.name,date:shanghai(x.announcementTime),id:String(x.announcementId),title:x.announcementTitle.replace(/<[^>]+>/g,''),url:'https://static.cninfo.com.cn/'+x.adjunctUrl}));
}
