import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import app from '../pages/out/_worker.js';
import {openDb} from './local-db.mjs';

const origin = 'https://pages.example';
const pass = 'test-fixture-password';
const env = {
  DB: openDb(),
  LOGIN_DIGEST: createHash('sha256').update(pass).digest('hex'),
  SYNC_DIGEST: 'unused'
};
function request(path, options) {
  return app.fetch(new Request(origin + path, options), env);
}
function login(password) {
  return request('/login', {method: 'POST', headers: {origin}, body: new URLSearchParams({password})});
}
const db=env.DB;
const meta={code:'600001',name:'测试',listed:'2025-02-05',province:'浙江',kind:'A股',exchange:'SH',board:'主板'};
await db.prepare('INSERT INTO company VALUES(?,?,1)').bind(meta.code,JSON.stringify(meta)).run();
await db.prepare('INSERT INTO research VALUES(?,?,1,?)').bind(meta.code,'private test note','{"source":"https://private.example"}').run();
const rows=JSON.stringify([{code:meta.code,name:meta.name,date:'2026-12-11',close:10,state:'数据待核实',note:'legacy private note'}]);
for(const [id,kind] of [['weekly','完整周报'],['custom','手动研究快照']]){
 await db.prepare('INSERT INTO reports VALUES(?,?,?,?,?)').bind(id,'2026-12-11T10:00:00Z',kind,1,rows).run();
}
const home=await request('/');
assert.equal(home.status,200);
assert.equal(home.headers.get('set-cookie'),null);
assert.equal((await request('/login')).status,302);
assert.match(await (await request('/admin')).text(),/管理口令/);
const forged={headers:{'oai-authenticated-user-id':'owner'}};
const state=await (await request('/api/state',forged)).json();
assert.equal(state.readOnly,true);
assert.equal(state.stocks[0].code,meta.code);
for(const field of ['note','watch','review'])assert.ok(!(field in state.stocks[0]));
for(const field of ['themes','jobs','notices'])assert.ok(!(field in state));
assert.deepEqual(state.reports.map(r=>r.id),['weekly']);
assert.equal((await request('/api/history?id=custom')).status,404);
const weekly=await (await request('/api/history?id=weekly')).json();
assert.equal(weekly.rows[0].close,10);
assert.ok(!('note' in weekly.rows[0]));
for(const path of ['report','research','settings','tick','phone-login','theme','log','ingest','read']){
 assert.equal((await request('/api/'+path,{method:'POST',headers:{origin},body:'{}'})).status,401);
}
assert.equal((await request('/api/config',forged)).status,401);
assert.equal((await login('0000-0000-0000-0000')).status,401);
const primary=await login(pass);
assert.equal(primary.status,303);
const cookie=primary.headers.get('set-cookie').split(';')[0];
const owner=await (await request('/api/state',{headers:{cookie}})).json();
assert.equal(owner.readOnly,false);
assert.equal(owner.stocks[0].note,'private test note');
assert.equal(owner.stocks[0].watch,true);
assert.equal(owner.reports.length,2);
assert.equal((await request('/logout',{method:'POST',headers:{cookie,origin}})).status,303);
assert.equal((await (await request('/api/state',{headers:{cookie}})).json()).readOnly,true);
console.log('PASS public browsing, private record isolation, read-only APIs, owner access and logout');
