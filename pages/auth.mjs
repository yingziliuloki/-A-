const loginPage = error => new Response('<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>登录 · A股周期观察台</title><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#edf3f4;color:#193744;font:16px/1.6 system-ui,sans-serif}main{padding:32px;width:min(90vw,410px);background:white;border-top:5px solid #227f72;border-radius:10px;box-shadow:0 10px 40px #17394312}h1{font-size:28px;margin:0}p{color:#5a7078}label{display:grid;gap:5px}input,button{width:100%;font:inherit;padding:10px;border-radius:5px;border:1px solid #a6babe}button{margin-top:16px;background:#136e62;color:white;border:0}small{color:#943620}</style><main><h1>A股周期观察台</h1><p>登录私人研究空间</p><form action="/login" method="post"><label>访问口令或手机登录码<input name="password" type="password" required autocomplete="current-password"></label>'+(error?'<small>口令不正确，或手机登录码已失效。</small>':'')+'<button>登录</button></form></main></html>',{status:401,headers:{'content-type':'text/html;charset=utf-8','cache-control':'no-store','referrer-policy':'same-origin',"content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
const sessionCookie='__Host-research';
async function pagesHandler(request,env) {
 const url=new URL(request.url), method=request.method, secureHeaders={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin'};
 if(!env.LOGIN_DIGEST||!env.SYNC_DIGEST)return new Response('私人访问尚未配置',{status:503,headers:secureHeaders});
 if(url.pathname==='/login'&&method==='POST'){
  if(request.headers.get('origin')!==url.origin)return new Response('来源校验失败',{status:403});
  const pass=(await request.formData()).get('password');
  if(typeof pass!=='string'||pass.length>100)return loginPage(true);
  if(await digest(pass)!==env.LOGIN_DIGEST){
   const code=pass.trim().toUpperCase().replace(/[\s-]/g,'');
   if(!/^[0-9A-F]{16}$/.test(code))return loginPage(true);
   const used=await stmt(env.DB,"DELETE FROM kv WHERE k='phone-login' AND json_extract(value,'$.digest')=? AND json_extract(value,'$.expires')>?",await digest(code),Date.now()).run();
   if(!used.meta.changes)return loginPage(true);
  }
  const token=crypto.randomUUID()+crypto.randomUUID(),until=Date.now()+7*86400000;
  await env.DB.batch([stmt(env.DB,'DELETE FROM sessions WHERE expires<=?',Date.now()),stmt(env.DB,'INSERT INTO sessions VALUES(?,?)',await digest(token),until)]);
  return new Response(null,{status:303,headers:{...secureHeaders,location:'/','set-cookie':sessionCookie+'='+token+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800'}});
 }
 const incoming=request.headers.get('X-Collector-Key');
 const machine=!!incoming && await digest(incoming)===env.SYNC_DIGEST && ['/api/ingest','/api/report','/api/state','/api/config','/api/log','/api/source-status'].includes(url.pathname);
 const match=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-research=([a-f\d-]{72})(?:;|$)/);
 const session=match?await first(env.DB,'SELECT digest FROM sessions WHERE digest=? AND expires>?',await digest(match[1]),Date.now()):null;
 if(!session&&!machine)return url.pathname.startsWith('/api/')?json({error:'请先登录'},401):loginPage(false);
 if(session&&url.pathname==='/api/phone-login'&&method==='POST'){
  if(request.headers.get('origin')!==url.origin)return json({},403);
  const code=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
  await put(env.DB,'phone-login',{digest:await digest(code),expires:Date.now()+600000}).run();
  return json({code:code.match(/.{4}/g).join('-')});
 }
 if(machine&&url.pathname==='/api/source-status'){
  const probe=async fn=>{try{return await fn()}catch(e){return {error:e.message}}};
  const symbol=parse((await first(env.DB,'SELECT meta FROM company WHERE active=1 LIMIT 1'))?.meta);
  return json({calendar:await probe(async()=>Object.keys((await calendar(shanghai().slice(0,7))).days).length),
    shanghai:await probe(async()=>(await catalogPage('SH')).items.length),
    finance:symbol?await probe(async()=>{const s=await observation(symbol);return {date:s.date,report:s.report,warnings:s.warnings}}):null,
    filings:symbol?await probe(async()=>(await announcements(symbol)).length):null});
 }
 if(url.pathname==='/logout'&&method==='POST'&&session&&request.headers.get('origin')===url.origin){
  await stmt(env.DB,'DELETE FROM sessions WHERE digest=?',session.digest).run();
  return new Response(null,{status:303,headers:{...secureHeaders,location:'/','set-cookie':sessionCookie+'=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'}});
 }
 if(machine&&url.pathname==='/api/config')return json({...await config(env.DB),requested:await all(env.DB,"SELECT id FROM jobs WHERE kind='手动刷新' AND state IN ('排队中','运行中','待重试') AND substr(id,1,10)=? ORDER BY at LIMIT 1",shanghai())});
 if(session&&url.pathname==='/api/tick'&&method==='POST'){
  if(request.headers.get('origin')!==url.origin)return json({},403);
  const pending=await first(env.DB,"SELECT id FROM jobs WHERE kind='手动刷新' AND state IN ('排队中','运行中','待重试') AND substr(id,1,10)=? LIMIT 1",shanghai());
  if(!pending)await stmt(env.DB,"INSERT INTO jobs(id,kind,at,state,message) VALUES(?,'手动刷新',?,'排队中','等待采集端执行')",shanghai()+'/'+crypto.randomUUID(),stamp()).run();
  return json({more:false,state:'排队中'});
 }
 if(machine&&url.pathname==='/api/log'&&method==='POST'){
  const x=await request.json();
  await stmt(env.DB,'INSERT INTO jobs(id,kind,at,state,cursor,message) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,cursor=excluded.cursor,message=excluded.message',x.id,x.kind,x.at,x.state,x.cursor||0,x.message||'').run();
  if(x.state==='待重试')await stmt(env.DB,'INSERT OR IGNORE INTO notice(id,at,title) VALUES(?,?,?)',x.id+'/失败',x.at,x.kind+'更新异常 · '+String(x.message||'').slice(0,200)).run();
  return json({ok:true});
 }
 return dispatch(request,env,{user:session?'owner':null,machine});
}
export default {async fetch(request,env){try{return await pagesHandler(request,env)}catch(e){return json({error:'服务暂不可用，请稍后重试'},503)}}};
