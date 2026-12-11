import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {openDb} from './local-db.mjs';
import {adjustedMetrics} from '../src/rules.mjs';
import worker from '../dist/server/index.js';
const dir=process.argv[2],db=openDb(),cat=JSON.parse(await readFile(join(dir,'catalog.json'),'utf8'));
const put=(k,v)=>db.prepare('INSERT INTO kv VALUES(?,?)').bind(k,JSON.stringify(v)).run();
await put('catalog-date',cat.date);
for(const [m,v] of Object.entries(cat.cal))await put('cal-'+m,v);
for(const meta of cat.stocks){const raw=JSON.parse(await readFile(join(dir,meta.code+'.json'),'utf8'));const {history,factors,financialHistory,news,unlocks,...summary}=raw;
summary.metrics=adjustedMetrics(raw,factors);summary.events=news.filter(n=>/减持|解禁|限售股|风险警示/.test(n.title));summary.nextUnlock=unlocks.map(u=>u.FREE_DATE.slice(0,10)).sort()[0];
await db.prepare('INSERT INTO company VALUES(?,?,1)').bind(meta.code,JSON.stringify(meta)).run();
await db.prepare('INSERT INTO obs VALUES(?,?,?)').bind(meta.code,JSON.stringify(summary),JSON.stringify({history,factors,financialHistory,news,unlocks})).run()}
const base='http://127.0.0.1:18467';
createServer(async(req,res)=>{try{if(req.headers.host!=='127.0.0.1:18467'){res.writeHead(403).end();return}
const chunks=[];for await(const chunk of req)chunks.push(chunk);
const response=await worker.fetch(new Request(base+req.url,{method:req.method,headers:{...req.headers,'oai-authenticated-user-id':'loopback-preview'},body:chunks.length?Buffer.concat(chunks):undefined}),{DB:db});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()))}catch{res.writeHead(500).end()}}).listen(18467,'127.0.0.1',()=>console.log(base));
