import assert from 'node:assert/strict';
import {openDb} from './local-db.mjs';
import {saveStock} from '../src/server.mjs';
import {retainHistory} from '../pages/market/observation.mjs';
import worker from '../pages/market/worker.mjs';
import {shanghai} from '../src/market.mjs';

const first=['2025-01-07',10,10,10,10,500], second=['2025-01-08',11,11,11,11,500];
const prior={history:[first,second],sources:{adjustment:'exchange'},factors:{[first[0]]:1,[second[0]]:1}};
const incoming={history:[second],date:second[0],sources:{}};
retainHistory(incoming,prior);
assert.deepEqual(incoming.history,[first,second]);
assert.equal(incoming.factors,prior.factors);
const db=openDb();
const store=(sql,...params)=>db.prepare(sql).bind(...params).run();
const meta={code:'600001',name:'测试',listed:first[0],kind:'A股',exchange:'SH',province:'浙江',board:'主板'};
await store('INSERT INTO company VALUES(?,?,1)',meta.code,JSON.stringify(meta));
const stock={...meta,...incoming,collected:'2025-01-08T09:00:00Z',issue:10,close:11};
await saveStock(db,stock);
await saveStock(db,{...stock,date:first[0],collected:'2025-01-09T12:00:00Z',close:10});
assert.equal(JSON.parse((await db.prepare('SELECT brief FROM obs').first()).brief).close,11);
const day=shanghai(),month=day.slice(0,7),parked=Date.parse(day+'T07:05:00+08:00');
const prev=new Date(Date.parse(month+'-01')-86400000).toISOString().slice(0,10);
const key=day+'/test';
for(const [k,v] of [['cal-'+month,{days:{[day]:false}}],['cal-'+prev.slice(0,7),{days:{[prev]:true}}],['cloud-catalog',day+'/3']]){
 await store('INSERT INTO kv VALUES(?,?)',k,JSON.stringify(v));
}
await store("INSERT INTO jobs(id,kind,at,state,message) VALUES(?,'手动刷新',?,'排队中','')",key,day);
const sent=[];
const env={DB:db,WORK:{sendBatch:async batch=>sent.push(...batch)}};
await worker.scheduled({scheduledTime:parked},env);
assert.deepEqual(sent.map(x=>x.body.type),['unlocks','stock']);
assert.equal(sent[1].body.expected,prev);
await store('UPDATE cloud_item SET done=1 WHERE run=?',key);
await worker.scheduled({scheduledTime:parked},env);
await worker.scheduled({scheduledTime:parked},env);
assert.equal((await db.prepare('SELECT state FROM jobs').first()).state,'完成');
assert.equal((await db.prepare('SELECT count(*) n FROM reports').first()).n,1);
console.log('PASS historical price preservation, stale row protection, cloud dispatch and idempotent completion');
