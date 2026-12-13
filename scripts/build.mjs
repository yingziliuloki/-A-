import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
const read=p=>readFile(p,'utf8');
const modules=['market','rules','unlocks','verifier','server'];
const chunks=await Promise.all(modules.map(async m=>(await read('src/'+m+'.mjs')).replace(/^import .+?;\r?\n/gm,'').replace(/^export (?!default)/gm,'')));
const research=(await Promise.all(['ui/research.js','ui/unlocks.js'].map(read))).join('\n');
const style=await read('ui/style.css'),client=(await read('ui/client.js')).replace('reload().catch(fail);',()=>research+'\nreload().catch(fail);');
const page=(await read('ui/index.html')).replace('/*STYLE*/',()=>style).replace('/*SCRIPT*/',()=>client);
await mkdir('dist/server',{recursive:true});await cp('drizzle','dist/drizzle',{recursive:true});await cp('.openai','dist/.openai',{recursive:true});
await writeFile('dist/server/index.js','const PAGE='+JSON.stringify(page)+';\n'+chunks.join('\n'));
