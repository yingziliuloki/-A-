import '../scripts/build.mjs';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
const source=await readFile('dist/server/index.js','utf8'), adapter=await readFile('pages/auth.mjs','utf8');
const i=source.lastIndexOf('export default {async fetch');
if(i<0)throw Error('找不到服务入口');
await mkdir('pages/out',{recursive:true});
await writeFile('pages/out/_worker.js',source.slice(0,i)+adapter);
await writeFile('pages/out/_routes.json',JSON.stringify({version:1,include:['/*'],exclude:[]}));
