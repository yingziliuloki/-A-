import assert from 'node:assert/strict';
import {openDb} from './local-db.mjs';
import {syncUnlocks,unlockView,unlockSlot} from '../src/unlocks.mjs';
import {shanghai} from '../src/market.mjs';

const db=openDb(),day=shanghai(),start=Date.parse(day+'T00:00:00+08:00');
const dateAt=d=>shanghai(start+d*86400000);
const base={SECURITY_CODE:'001239',SECUCODE:'001239.SZ',MARKET_TYPE:'szzb',SECURITY_TYPE_CODE:'058001001',LISTING_STATE:'0',
 SECURITY_NAME_ABBR:'样本',FREE_DATE:dateAt(30),FREE_SHARES_TYPE:'首发限售',CURRENT_FREE_SHARES:100,ABLE_FREE_SHARES:120,TOTALSHARES_RATIO:0.25};
const sample=[base,{...base,FREE_DATE:dateAt(31)},{...base,FREE_DATE:day,SECUCODE:'688123.SH',SECURITY_CODE:'688123',MARKET_TYPE:'kcb'},
 {...base,SECUCODE:'900001.BJ',SECURITY_CODE:'900001',MARKET_TYPE:null},{...base,LISTING_STATE:'2',SECURITY_CODE:'000001',SECUCODE:'000001.SZ'},
 {...base,SECURITY_NAME_ABBR:'*ST样本',SECURITY_CODE:'000002',SECUCODE:'000002.SZ'}];
const payload=(data,count=data.length)=>async()=>Response.json({code:0,result:{count,pages:Math.ceil(count/500),data}});
const target=unlockSlot(start);
await syncUnlocks(db,target,payload(sample));
const view=(days,scope='allowed',star=false)=>unlockView(db,{star,gem:false},new URLSearchParams({days,scope}));
assert.deepEqual((await view(30)).events.map(x=>[x.code,x.percent,x.shares,x.planned]),[['001239',25,100,120]]);
assert.equal((await view(60)).events.length,2);
assert.equal((await view(7,'outside')).events[0].code,'688123');
assert.equal((await view(7,'allowed',true)).events[0].code,'688123');
assert.equal(await view(365),null);
const next=unlockSlot(start+12*3600000);
await assert.rejects(syncUnlocks(db,next,payload(sample,sample.length+1)),/不完整/);
assert.equal((await view(30)).events.length,1);
await syncUnlocks(db,next,payload([]));
assert.deepEqual((await view(30)).events,[]);
console.log('PASS future date windows, A-share metadata, board permissions, units and atomic calendar replacement');
