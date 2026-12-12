import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {calendar,catalogPage,observation,announcements,shanghai} from '../src/market.mjs';
const dir=process.argv[2]; if(!dir)throw Error('请指定私有输出目录');
await mkdir(dir,{recursive:true});
const date=shanghai(),cal={};
for(const d of [Date.parse(date),Date.parse(date)-31*86400000,Date.parse(date)-15*86400000]){
 const month=shanghai(d).slice(0,7);if(!cal[month])cal[month]=await calendar(month);
}
const stocks=[];
for(const ex of ['SH','STAR','SZ']){
 for(let page=1;;page++){const result=await catalogPage(ex,page,Number(date.slice(0,4))-(Number(process.argv[3])||3)+1);stocks.push(...result.items);if(!result.next)break;}
}
console.log('交易所确认的浙江近三年 A 股',stocks.length);
await writeFile(dir+'/catalog.json',JSON.stringify({date,cal,stocks}));
let cursor=0;
async function worker(){
 while(cursor<stocks.length){const s=stocks[cursor++];try {
  const obs=await observation(s);
  try{obs.news=await announcements(s)}catch{obs.warnings.push('巨潮公告');obs.news=[]}
  await writeFile(dir+'/'+s.code+'.json',JSON.stringify(obs));
  console.log(s.code,obs.date,obs.report,obs.news.length,obs.warnings.join(','));
 }catch(e){console.error(s.code,e.message);process.exitCode=1}}
}
await Promise.all(Array.from({length:3},worker));
