let unlockDays=30,unlockScope='allowed',unlockSearch='',unlockPage=0,unlockData,unlockRequest=0;
const unlockPageSize=20;

function unlockPool(){
 queueMicrotask(loadUnlocks);
 const options=[7,30,60,90].map(d=>'<option value="'+d+'" '+(unlockDays===d?'selected':'')+'>未来 '+d+' 天</option>').join('');
 return '<section class="card"><div class="toolbar"><label>距解禁 <select id="unlock-days">'+options+'</select></label>'+
   '<select id="unlock-scope" aria-label="交易权限"><option value="allowed">当前交易权限</option><option value="outside" '+(unlockScope==='outside'?'selected':'')+'>权限外观察</option></select>'+
   '<input type="search" id="unlock-search" aria-label="搜索解禁股票" value="'+e(unlockSearch)+'" placeholder="搜索名称或代码"></div>'+
   '<div id="unlock-results" aria-live="polite">正在读取解禁日历…</div></section>';
}

async function loadUnlocks(){
 const ticket=++unlockRequest;
 if(page!=='即将解禁')return;
 unlockData=null;$('#unlock-results').textContent='正在读取解禁日历…';
 try{
   const data=await api('unlocks?'+new URLSearchParams({days:unlockDays,scope:unlockScope}));
   if(ticket!==unlockRequest||page!=='即将解禁')return;
   unlockData=data;drawUnlocks();
 }catch(error){if(ticket===unlockRequest&&page==='即将解禁')$('#unlock-results').innerHTML=empty(error.message)+btn('重试','unlock-retry',true)}
}

const unlockCompanyLink=x=>'<button class="link" data-unlock-code="'+e(x.code)+'">'+e(x.name)+'</button>';
const unlockSource=x=>link('个股解禁日历','https://data.eastmoney.com/stockcalendar/'+encodeURIComponent(x.code)+'.html');
const daysToUnlock=x=>Math.round((Date.parse(x.date)-Date.parse(unlockData.day))/86400000);
const unlockWhen=x=>daysToUnlock(x)===0?'今天':daysToUnlock(x)+' 天后';
const unlockPe=m=>m?.pe<0?'亏损 · '+n(m.pe):m?.pe>0?n(m.pe):'—';
const unlockPb=m=>m?.pb<0?'负净资产 · '+n(m.pb):m?.pb>0?n(m.pb):'—';
const unlockBreak=m=>m?.discount==null?'破发待核实':m.discount>0?'破发 '+pct(m.discount):m.discount<0?'高于发行价 '+pct(-m.discount):'与发行价持平';
const unlockQuoteDate=m=>m?.date?e(m.date)+(unlockData.expectedClose&&m.date<unlockData.expectedClose?' · 待更新':''):'行情待同步';
const unlockValuations=m=>[['收盘价 / 元',n(m?.close)],['IPO 发行价 / 元',n(m?.issue)],['可比发行价 / 元',n(m?.comparable)],['PE（TTM）',unlockPe(m)],['PB（MRQ）',unlockPb(m)],['PS（TTM）',n(m?.ps)]];
const unlockMetricGrid=m=>'<dl class="unlock-metrics">'+unlockValuations(m).map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>';

function drawUnlocks(){
 if(!unlockData||!$('#unlock-results'))return;
 const x=unlockData,term=unlockSearch.trim().toLowerCase();
 const matches=x.events.filter(r=>(r.name+r.code).toLowerCase().includes(term));
 const maxPage=Math.max(1,Math.ceil(matches.length/unlockPageSize));
 unlockPage=Math.max(0,Math.min(maxPage-1,unlockPage));
 const slice=matches.slice(unlockPage*unlockPageSize,(unlockPage+1)*unlockPageSize);
 const summary='<div class="section"><h2>'+new Set(matches.map(r=>r.code)).size+' 只股票 · '+matches.length+' 批解禁</h2><small>'+e(x.day)+' 至 '+e(x.end)+'</small></div>';
 const tableRows=slice.map(r=>{const m=r.metric;return [r.date+'<br><small>'+unlockWhen(r)+'</small>',unlockCompanyLink(r)+'<br><small>'+e(r.code+' · '+r.board)+'</small>',n(m?.close)+'<br><small>'+unlockQuoteDate(m)+'</small>',n(m?.issue)+' / '+n(m?.comparable),unlockBreak(m),unlockPe(m),unlockPb(m),n(r.shares)+'<br><small>'+e(r.type)+'</small>',pct(r.percent)];});
 const cards=slice.map(r=>'<div class="unlock-item"><div class="section">'+unlockCompanyLink(r)+'<strong>'+unlockWhen(r)+'</strong></div><small>'+e(r.code+' · '+r.board+' · '+r.date)+'</small><p class="unlock-break">'+unlockBreak(r.metric)+'</p>'+unlockMetricGrid(r.metric)+'<small>行情日 '+unlockQuoteDate(r.metric)+'</small><small>'+e(r.type)+' · 本次流通 '+n(r.shares)+' 万股 · 占总股本 '+pct(r.percent)+'</small></div>').join('');
 const list=matches.length?'<div class="unlock-table">'+table(['解禁日期','股票','收盘价 / 元','IPO / 可比发行价','破发情况（可比口径）','PE（TTM）','PB（MRQ）','本次流通 / 万股','占总股本'],tableRows)+'</div><div class="unlock-cards">'+cards+'</div>':empty(term?'没有匹配名称或代码的解禁记录。':'此时间范围和交易权限下没有解禁记录。');
 const pager=maxPage>1?'<div class="toolbar"><button class="btn secondary" data-act="unlock-prev" '+(!unlockPage?'disabled':'')+'>上一页</button><span>'+ (unlockPage+1)+' / '+maxPage+'</span><button class="btn secondary" data-act="unlock-next" '+(unlockPage+1===maxPage?'disabled':'')+'>下一页</button></div>':'';
 const stale=x.asOf!==x.day?'<p class="tip">今天的同步尚未完成。当前日历上次覆盖至 '+e(x.through)+'。</p>':'';
 const unique=[...new Map(matches.map(r=>[r.code,r])).values()],current=unique.filter(r=>r.metric?.date&&r.metric.date===x.expectedClose).length,verified=unique.filter(r=>r.metric?.discount!=null).length;
 const coverage='<p class="foot">应有收盘日 '+e(x.expectedClose||'待核实')+' · 行情已更新 '+current+' / '+unique.length+' 只 · 破发可核实 '+verified+' / '+unique.length+' 只。点击股票查看详情。</p>';
 $('#unlock-results').innerHTML=x.collected?summary+stale+coverage+list+pager+'<p class="foot">破发以复权后的可比发行价计算；复权链不完整时显示待核实。PE 使用滚动市盈率，负值标为亏损；PB 使用最近一期每股净资产。行情与估值按交易日收盘更新。</p><p class="foot">东方财富解禁日历 · 云端同步 '+e(local(x.collected))+'。未来日期和数量以公司上市流通公告为准。</p>':empty('首轮解禁日历正在同步。')+btn('重新读取','unlock-retry',true);
}

function showUnlockStock(code){
 const rows=unlockData?.events.filter(x=>x.code===code);
 if(!rows?.length)return;
 const s=rows[0],m=s.metric;
 const nominal=m?.nominal==null?'待核实':m.nominal>0?'低于原始发行价 '+pct(m.nominal):m.nominal<0?'高于原始发行价 '+pct(-m.nominal):'与原始发行价持平';
 show('<small>'+e(s.code+' · '+s.exchange+' · '+s.board)+'</small><h1>'+e(s.name)+'</h1>'+card('破发情况与估值','<h2>'+unlockBreak(m)+'</h2>'+unlockMetricGrid(m)+'<p>总市值 '+(m?.cap==null?'—':n(m.cap/1e8)+' 亿元')+'</p><p class="foot">行情日 '+unlockQuoteDate(m)+' · 指标采集 '+e(m?.collected?local(m.collected):'待同步')+'</p><p class="foot">可比发行价 = IPO 发行价 × 上市日后复权因子 ÷ 行情日后复权因子。破发幅度 =（1 − 收盘价 ÷ 可比发行价）× 100%。</p><p class="foot">原始价格对比（未复权） '+nominal+'。分红、送转股等会影响直接比较，破发判断使用上方可比口径。复权链未核齐时不作破发判断。</p>')+'<p>当前时间范围内的解禁安排</p>'+
 rows.map(r=>card(r.date+' · '+unlockWhen(r),'<p>'+e(r.type)+'</p>'+tiles([['计划解禁 / 万股',n(r.planned)],['本次流通 / 万股',n(r.shares)],['本次流通占总股本',pct(r.percent)],['涉及股东数',n(r.holders,0)]]))).join('')+
 '<p>'+unlockSource(s)+'　'+link('公司公告','https://data.eastmoney.com/notices/stock/'+s.code+'.html')+'　'+link('发行资料','https://data.eastmoney.com/xg/xg/detail/'+s.code+'.html')+'　'+link('估值数据','https://data.eastmoney.com/gzfx/detail/'+s.code+'.html')+'　'+link('复权因子','https://finance.sina.com.cn/realstock/company/'+s.exchange.toLowerCase()+s.code+'/hfq.js')+'</p>');
}

document.addEventListener('change',ev=>{
 if(ev.target.id!=='unlock-days'&&ev.target.id!=='unlock-scope')return;
 unlockDays=Number($('#unlock-days').value);unlockScope=$('#unlock-scope').value;unlockPage=0;loadUnlocks();
});
document.addEventListener('input',ev=>{
 if(ev.target.id==='unlock-search'){unlockSearch=ev.target.value;unlockPage=0;drawUnlocks()}
});
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button');if(!b||page!=='即将解禁')return;
 if(b.dataset.unlockCode)showUnlockStock(b.dataset.unlockCode);
 if(b.dataset.act==='unlock-retry')loadUnlocks();
 if(b.dataset.act==='unlock-prev'||b.dataset.act==='unlock-next'){unlockPage+=b.dataset.act==='unlock-next'?1:-1;drawUnlocks()}
});
