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

function drawUnlocks(){
 if(!unlockData||!$('#unlock-results'))return;
 const x=unlockData,term=unlockSearch.trim().toLowerCase();
 const matches=x.events.filter(r=>(r.name+r.code).toLowerCase().includes(term));
 const maxPage=Math.max(1,Math.ceil(matches.length/unlockPageSize));
 unlockPage=Math.max(0,Math.min(maxPage-1,unlockPage));
 const slice=matches.slice(unlockPage*unlockPageSize,(unlockPage+1)*unlockPageSize);
 const summary='<div class="section"><h2>'+new Set(matches.map(r=>r.code)).size+' 只股票 · '+matches.length+' 批解禁</h2><small>'+e(x.day)+' 至 '+e(x.end)+'</small></div>';
 const tableRows=slice.map(r=>[r.date+'<br><small>'+unlockWhen(r)+'</small>',unlockCompanyLink(r)+'<br><small>'+e(r.code+' · '+r.board)+'</small>',e(r.type),n(r.planned),n(r.shares),pct(r.percent),unlockSource(r)]);
 const cards=slice.map(r=>'<div class="unlock-item"><div class="section">'+unlockCompanyLink(r)+'<strong>'+unlockWhen(r)+'</strong></div><small>'+e(r.code+' · '+r.board+' · '+r.date)+'</small><div>'+e(r.type)+'</div><small>本次流通 '+n(r.shares)+' 万股 · 占总股本 '+pct(r.percent)+'</small></div>').join('');
 const list=matches.length?'<div class="unlock-table">'+table(['解禁日期','股票','限售类型','计划解禁 / 万股','本次流通 / 万股','占总股本','来源'],tableRows)+'</div><div class="unlock-cards">'+cards+'</div>':empty(term?'没有匹配名称或代码的解禁记录。':'此时间范围和交易权限下没有解禁记录。');
 const pager=maxPage>1?'<div class="toolbar"><button class="btn secondary" data-act="unlock-prev" '+(!unlockPage?'disabled':'')+'>上一页</button><span>'+ (unlockPage+1)+' / '+maxPage+'</span><button class="btn secondary" data-act="unlock-next" '+(unlockPage+1===maxPage?'disabled':'')+'>下一页</button></div>':'';
 const stale=x.asOf!==x.day?'<p class="tip">今天的同步尚未完成。当前日历上次覆盖至 '+e(x.through)+'。</p>':'';
 $('#unlock-results').innerHTML=x.collected?summary+stale+list+pager+'<p class="foot">东方财富解禁日历 · 云端同步 '+e(local(x.collected))+'。未来日期和数量以公司上市流通公告为准。</p>':empty('首轮解禁日历正在同步。')+btn('重新读取','unlock-retry',true);
}

function showUnlockStock(code){
 const rows=unlockData?.events.filter(x=>x.code===code);
 if(!rows?.length)return;
 const s=rows[0];
 show('<small>'+e(s.code+' · '+s.exchange+' · '+s.board)+'</small><h1>'+e(s.name)+'</h1><p>当前时间范围内的解禁安排</p>'+
 rows.map(r=>card(r.date+' · '+unlockWhen(r),'<p>'+e(r.type)+'</p>'+tiles([['计划解禁 / 万股',n(r.planned)],['本次流通 / 万股',n(r.shares)],['本次流通占总股本',pct(r.percent)],['涉及股东数',n(r.holders,0)]]))).join('')+
 '<p>'+unlockSource(s)+'　'+link('公司公告','https://data.eastmoney.com/notices/stock/'+s.code+'.html')+'</p>');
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
