import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
export function openDb(file=':memory:'){
 const store=new DatabaseSync(file);
 if (!store.prepare("SELECT 1 FROM sqlite_master WHERE name='company'").get())store.exec(readFileSync(new URL('../drizzle/0000_observatory.sql',import.meta.url),'utf8'));
 function statement(sql,params=[]){return {bind:(...args)=>statement(sql,args),first:async()=>store.prepare(sql).get(...params),all:async()=>({results:store.prepare(sql).all(...params)}),run:async()=>({meta:store.prepare(sql).run(...params)})}}
 return {prepare:statement,batch:async statements=>{store.exec('BEGIN IMMEDIATE');try{for(const st of statements)await st.run();store.exec('COMMIT')}catch(e){store.exec('ROLLBACK');throw e}}};
}
