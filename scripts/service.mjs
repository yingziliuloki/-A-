import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
process.stdin.setRawMode?.(true);process.stdin.setEncoding('utf8');console.log('Ready for private service input');
let input='';
for await(const chunk of process.stdin){input+=chunk;if(/[\r\n]/.test(input))break}
process.stdin.setRawMode?.(false);
const {token,origin,dir,action,kind}=JSON.parse(input.trim());
const sha=v=>createHash('sha256').update(v).digest('hex');
const proof=sha('ashare-update-v1/'+token);
async function req(route,data){
 const response=await fetch(new URL(route,origin),{redirect:'error',method:data?'POST':'GET',headers:{'OAI-Sites-Authorization':'Bearer '+token,'X-Research-Writer':proof,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(90000)});
 if(!response.ok)throw Error('HTTP '+response.status+' '+(await response.text()).slice(0,180));
 return response.json();
}
if(action==='init'){await writeFile('src/verifier.mjs','export const writerHash = '+JSON.stringify(sha(proof))+';\n');}
else if(action==='sync'){
 const cat=JSON.parse(await readFile(join(dir,'catalog.json'),'utf8'));
 await req('/api/ingest',{type:'catalog',data:cat});
 for(const stock of cat.stocks){
 const data=JSON.parse(await readFile(join(dir,stock.code+'.json'),'utf8'));await req('/api/ingest',{type:'stock',data});
 }
 console.log(JSON.stringify(await req('/api/report',{kind:'首次发布核验'})));
} else if(action==='tick'){
 let r;
 for(let n=0;n<500;n++){r=await req('/api/tick',{kind});if(!r.more)break}
 console.log(JSON.stringify(r));
} else {
 const data=await req('/api/state');console.log(JSON.stringify({count:data.stocks.length,date:data.date,latest:data.latest,calendar:data.trade,history:data.reports.length,jobs:data.jobs.slice(0,2)}));
}
process.exit(0);
