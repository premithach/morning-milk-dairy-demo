import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import './build.mjs';
const {default:worker}=await import('./dist/server/index.js');
const db=new DatabaseSync(process.env.MILK_DB||'morning-milk.sqlite');
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000');
if(!db.prepare("SELECT name FROM sqlite_schema WHERE name='app_state'").get()){
  db.exec(readFileSync('drizzle/0000_app_state.sql','utf8'));
}
const DB={prepare(sql){
  const stmt=db.prepare(sql);
  const query=args=>({first:()=>stmt.get(...args),run:()=>({meta:{changes:Number(stmt.run(...args).changes)}})});
  return {...query([]),bind:(...args)=>query(args)};
}};
const port=Number(process.env.PORT||3000);
createServer(async(req,res)=>{
  try{
    const buffers=[];
    let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>65536){res.writeHead(413).end();return;}buffers.push(chunk);}
    const request=new Request(new URL(req.url,'http://localhost:'+port),{method:req.method,headers:req.headers,
      body:buffers.length?Buffer.concat(buffers):undefined});
    const response=await worker.fetch(request,{...process.env,DB,FAIL_VERBOSE:true});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){console.error(error);res.writeHead(500).end();}
}).listen(port,process.env.MILK_HOST||'127.0.0.1',()=>console.log('Morning Milk on http://localhost:'+port));

